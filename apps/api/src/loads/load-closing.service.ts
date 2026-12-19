import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  type BeforeApplicationShutdown,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  UnauthorizedException,
} from "@nestjs/common";
import {
  type ApiError,
  type DriverActiveLoad,
  distanceMeters,
  type Position,
  RECEIPT_MAX_BYTES,
  type ReceiptRequest,
  RULES,
} from "@rastreio/shared";
import { and, eq, getTableColumns, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { BATCH_SIZE, drainInBatches } from "../common/drain-in-batches.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { deliveryReceipts, loads, trackingPoints, users } from "../db/schema.js";
import { coveragePercent } from "./coverage.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { ObjectExistsError, ReceiptStorage } from "./receipt-storage.js";
import { TRACKING_CLOCK_SKEW_MS } from "./tracking-limits.js";

const ROUTINE_EVERY_MS = 5 * 60_000;

/** Where tracking stops counting (section 6.4): no photo or confirmation after it. */
export const trackingLimit = (startedAt: Date) =>
  startedAt.getTime() + RULES.TRACKING_MAX_HOURS * 3_600_000;

type TrackedLoad = typeof loads.$inferSelect & { trackingStartedAt: Date; now: number };

/**
 * A close at the server's clock (shipper, interrupt) keeps every point already stored: each one
 * arrived before the close, so it was recorded before it, even when a phone clock ahead of the
 * server (inside the accepted skew) stamped it later than the server's now (rule 6.3 and 6.4).
 */
function keptBeforeServerEnd(serverNow: number): number {
  return serverNow + TRACKING_CLOCK_SKEW_MS;
}

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

function notClosable(): ConflictException {
  const body: ApiError = { code: "load_not_closable" };
  return new ConflictException(body);
}

function notTracking(): ConflictException {
  const body: ApiError = { code: "not_tracking" };
  return new ConflictException(body);
}

function invalidReceipt(): BadRequestException {
  const body: ApiError = { code: "invalid_receipt" };
  return new BadRequestException(body);
}

const isJpeg = (photo: Buffer) => photo[0] === 0xff && photo[1] === 0xd8 && photo[2] === 0xff;

/**
 * Closes a tracked load (sections 6.4, 7 and 8; ADR 0050). The receipt or the shipper's
 * confirmation completes the load at once as `completed` with any coverage: if the load arrived,
 * the driver is paid. The row lock on the load makes the receipt and the shipper's confirmation
 * take turns, and the database never lets a closed load change: one outcome, decided once. Legacy
 * loads left in `tracking` with `shipper_closed_at` are completed by the periodic task. Never log a
 * position.
 */
@Injectable()
export class LoadClosingService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(LoadClosingService.name);
  private readonly routine = new PeriodicTask(
    async () => {
      await this.closeLegacyShipperCloses();
      await this.closeUnproven();
    },
    ROUTINE_EVERY_MS,
    this.logger,
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly driverLoads: DriverLoadsService,
    private readonly storage: ReceiptStorage,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.routine.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.routine.stop();
  }

  /** Only the driver of the load. A load already closed keeps its result and stores nothing. */
  async byReceipt(
    driverId: string,
    loadId: string,
    receipt: ReceiptRequest,
  ): Promise<DriverActiveLoad> {
    const photo = Buffer.from(receipt.photoBase64, "base64");
    let stored: string | null = null;
    try {
      await this.database.db.transaction(async (tx) => {
        const load = await this.lockForDriver(tx, driverId, loadId);
        if (load?.status === "closed" && load.trackingStartedAt) return;
        if (load?.status !== "tracking") throw notFound();
        const tracked = load as TrackedLoad;
        // A legacy pending close already completed the load: the photo is not stored.
        if (tracked.shipperClosedAt) {
          await this.closeLegacyShipperClose(tx, tracked);
          return;
        }

        const takenAt = Date.parse(receipt.takenAt);
        if (photo.length > RECEIPT_MAX_BYTES || !isJpeg(photo)) throw invalidReceipt();
        const startedAt = tracked.trackingStartedAt.getTime();
        if (
          takenAt < startedAt - TRACKING_CLOCK_SKEW_MS ||
          takenAt > trackingLimit(tracked.trackingStartedAt) ||
          takenAt > tracked.now + TRACKING_CLOCK_SKEW_MS
        ) {
          throw invalidReceipt();
        }
        const dropoff = { lat: tracked.dropoffLat, lng: tracked.dropoffLng };
        if (distanceMeters(receipt, dropoff) > RULES.RECEIPT_MAX_DISTANCE_METERS) {
          const body: ApiError = { code: "receipt_too_far" };
          throw new ConflictException(body);
        }

        const key = `${randomUUID()}.jpg`;
        try {
          await this.storage.put(key, photo);
        } catch (error) {
          if (!(error instanceof ObjectExistsError)) await this.discardStored(key);
          throw error;
        }
        stored = key;
        await tx.insert(deliveryReceipts).values({
          loadId,
          driverId,
          takenAt: new Date(takenAt),
          lat: receipt.lat,
          lng: receipt.lng,
          isMocked: receipt.isMocked ?? false,
          storageKey: key,
          sizeBytes: photo.length,
        });
        const endedAt = Math.min(Math.max(takenAt, startedAt), Math.trunc(tracked.now));
        // The official end is capped by the server clock, but the points and the photo share the
        // phone's clock: discard only what was recorded after the photo, so a phone clock ahead of
        // the server (within the skew already accepted) keeps the points taken before it (rule 6.4).
        const discardAfter = Math.max(takenAt, endedAt);
        await this.close(tx, tracked, "receipt", endedAt, () => receipt, discardAfter);
      });
    } catch (error) {
      if (stored !== null) await this.discardStored(stored);
      throw error;
    }
    return this.driverLoads.current(driverId);
  }

  /** Best effort: deleting a photo whose request failed must not hide the original error. */
  private async discardStored(key: string): Promise<void> {
    try {
      await this.storage.delete(key);
    } catch {
      // The original failure is the one that matters; a retry or retention cleans up later.
    }
  }

  /**
   * The shipper confirms the delivery, only during tracking. The load is completed at once, with
   * the coverage the points received so far give; repeating it changes nothing.
   */
  async byShipper(shipperId: string, loadId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const load = await this.lock(tx, and(eq(loads.id, loadId), eq(loads.shipperId, shipperId)));
      if (!load) throw notFound();
      if (load.status === "closed" && load.closedBy !== null) return;
      if (load.status !== "tracking") throw notClosable();
      if (load.trackingStartedAt && load.now > trackingLimit(load.trackingStartedAt)) {
        throw notClosable();
      }
      if (load.shipperClosedAt) {
        await this.closeLegacyShipperClose(tx, load as TrackedLoad);
        return;
      }
      const tracked = load as TrackedLoad;
      // The database clock read under the lock, in whole milliseconds like every timestamp column.
      const now = Math.trunc(tracked.now);
      await this.close(
        tx,
        tracked,
        "shipper",
        now,
        this.shipperEnd(tracked),
        keptBeforeServerEnd(now),
      );
    });
  }

  /**
   * The driver ends the trip at once (rule 5.7, decision 0053): `unproven_delivery`, no reward.
   * Only the driver's load in tracking, and not after the shipper closed it; repeating an
   * interrupt changes nothing.
   */
  async byDriverInterrupt(driverId: string, loadId: string): Promise<DriverActiveLoad> {
    await this.database.db.transaction(async (tx) => {
      const load = await this.lockForDriver(tx, driverId, loadId);
      if (!load) throw notFound();
      if (load.status === "closed" && load.interruptedAt !== null && load.driverId === driverId) {
        return;
      }
      if (load.status !== "tracking" || load.shipperClosedAt !== null) throw notTracking();
      const end = new Date(load.now);
      await this.discardPointsAfter(tx, loadId, new Date(keptBeforeServerEnd(load.now)));
      await tx
        .update(loads)
        .set({
          status: "closed",
          outcome: "unproven_delivery",
          closedAt: end,
          interruptedAt: end,
        })
        .where(eq(loads.id, loadId));
    });
    return this.driverLoads.current(driverId);
  }

  /**
   * Legacy pending closes (before part 14, development data only): completes each load left in
   * tracking with `shipper_closed_at` at that time, as the shipper's close would have.
   */
  async closeLegacyShipperCloses(): Promise<void> {
    const legacy = and(eq(loads.status, "tracking"), isNotNull(loads.shipperClosedAt));
    await drainInBatches(
      () => this.database.db.select({ id: loads.id }).from(loads).where(legacy).limit(BATCH_SIZE),
      ({ id }) =>
        this.database.db.transaction(async (tx) => {
          // Read again under the lock: repeating or a concurrent finish changes nothing.
          const load = await this.lock(tx, and(eq(loads.id, id), legacy));
          if (!load?.trackingStartedAt || !load.shipperClosedAt) return;
          await this.closeLegacyShipperClose(tx, load as TrackedLoad);
        }),
      this.logger,
    );
  }

  /**
   * No receipt nor confirmation within the maximum tracking: `unproven_delivery`, ending at that
   * limit (section 6.4). It is only decided after the sync window, so a photo taken in time and
   * uploaded late still counts (offline first). Legacy pending closes are not one of these:
   * `closeLegacyShipperCloses` finishes them.
   */
  async closeUnproven(): Promise<void> {
    const decideAfterHours = RULES.TRACKING_MAX_HOURS + RULES.UNPROVEN_SYNC_HOURS;
    const unproven = and(
      eq(loads.status, "tracking"),
      isNull(loads.shipperClosedAt),
      lte(loads.trackingStartedAt, sql`now() - make_interval(hours => ${decideAfterHours})`),
    );
    await drainInBatches(
      () => this.database.db.select({ id: loads.id }).from(loads).where(unproven).limit(BATCH_SIZE),
      ({ id }) =>
        this.database.db.transaction(async (tx) => {
          // Read again under the lock: a receipt or a confirmation may have come meanwhile.
          const load = await this.lock(tx, and(eq(loads.id, id), unproven));
          if (!load?.trackingStartedAt) return;
          const end = new Date(trackingLimit(load.trackingStartedAt));
          await this.discardPointsAfter(tx, id, end);
          await tx
            .update(loads)
            .set({ status: "closed", outcome: "unproven_delivery", closedAt: end })
            .where(eq(loads.id, id));
        }),
      this.logger,
    );
  }

  /**
   * No photo says where the truck is: a last point near the destination counts as parked there (an
   * imprecise address); farther away, the truck is taken to have moved on to it.
   */
  private shipperEnd(load: TrackedLoad): (last: Position | undefined) => Position {
    const dropoff = { lat: load.dropoffLat, lng: load.dropoffLng };
    return (last) =>
      last && distanceMeters(last, dropoff) <= RULES.RECEIPT_MAX_DISTANCE_METERS ? last : dropoff;
  }

  /** A load the old pending close left in tracking ends at its `shipper_closed_at`. */
  private async closeLegacyShipperClose(tx: DbExecutor, load: TrackedLoad): Promise<void> {
    if (!load.shipperClosedAt) throw new Error("load not marked as closed by the shipper");
    await this.close(tx, load, "shipper", load.shipperClosedAt.getTime(), this.shipperEnd(load));
  }

  /** Lock order of every flow: `users`, then the load. */
  private async lockForDriver(tx: DbExecutor, driverId: string, loadId: string) {
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, driverId), isNull(users.deletedAt)))
      .for("no key update");
    if (!user) {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
    return this.lock(tx, and(eq(loads.id, loadId), eq(loads.driverId, driverId)));
  }

  /** Nothing recorded after the end of the load is kept (section 6.3). */
  private async discardPointsAfter(tx: DbExecutor, loadId: string, end: Date): Promise<void> {
    await tx
      .delete(trackingPoints)
      .where(and(eq(trackingPoints.loadId, loadId), gt(trackingPoints.recordedAt, end)));
  }

  private async lock(tx: DbExecutor, where: ReturnType<typeof and>) {
    const [load] = await tx
      .select({
        ...getTableColumns(loads),
        now: sql<number>`(extract(epoch from clock_timestamp()) * 1000)::float8`,
      })
      .from(loads)
      .where(where)
      .for("update");
    return load;
  }

  private async close(
    tx: DbExecutor,
    load: TrackedLoad,
    closedBy: "receipt" | "shipper",
    endedAt: number,
    endPosition: (last: Position | undefined) => Position,
    discardAfter: number = endedAt,
  ): Promise<void> {
    const rows = await tx
      .select({ at: trackingPoints.recordedAt, lat: trackingPoints.lat, lng: trackingPoints.lng })
      .from(trackingPoints)
      .where(eq(trackingPoints.loadId, load.id))
      .orderBy(trackingPoints.recordedAt);
    const points = rows
      .map((row) => ({ ...row, at: row.at.getTime() }))
      .filter((point) => point.at <= endedAt);
    const coverage = coveragePercent({
      startedAt: load.trackingStartedAt.getTime(),
      endedAt,
      points,
      endPosition: endPosition(points.at(-1)),
    });
    await this.discardPointsAfter(tx, load.id, new Date(discardAfter));
    await tx
      .update(loads)
      .set({
        status: "closed",
        outcome: "completed",
        closedAt: new Date(endedAt),
        closedBy,
        coveragePercent: coverage,
      })
      .where(eq(loads.id, load.id));
  }
}
