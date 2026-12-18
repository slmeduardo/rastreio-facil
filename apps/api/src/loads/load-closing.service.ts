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
import { and, eq, getTableColumns, gt, isNull, lte, sql } from "drizzle-orm";
import { BATCH_SIZE, drainInBatches } from "../common/drain-in-batches.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { describeError } from "../common/safe-exception.filter.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { deliveryReceipts, loads, trackingPoints, users } from "../db/schema.js";
import { coveragePercent } from "./coverage.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { ReceiptStorage } from "./receipt-storage.js";
import { TRACKING_CLOCK_SKEW_MS } from "./tracking-limits.js";

const OVERDUE_EVERY_MS = 5 * 60_000;

/** Where tracking stops counting (section 6.4): no photo or confirmation after it. */
export const trackingLimit = (startedAt: Date) =>
  startedAt.getTime() + RULES.TRACKING_MAX_HOURS * 3_600_000;

type TrackedLoad = typeof loads.$inferSelect & { trackingStartedAt: Date; now: number };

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
 * Closes a tracked load (sections 6.4, 7 and 8). The row lock on the load makes the receipt and the
 * shipper's confirmation take turns, and the database never lets a closed load change: one outcome,
 * decided once. The shipper's confirmation ends the load at once but is only judged after the
 * driver's phone syncs, or after the sync deadline (plan 0030b). Never log a position.
 */
@Injectable()
export class LoadClosingService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(LoadClosingService.name);
  private readonly overdue = new PeriodicTask(
    async () => {
      await this.decideOverdue();
      await this.closeUnproven();
    },
    OVERDUE_EVERY_MS,
    this.logger,
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly driverLoads: DriverLoadsService,
    private readonly storage: ReceiptStorage,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.overdue.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.overdue.stop();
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
        const shipperClosedAt = tracked.shipperClosedAt?.getTime();
        const takenAt = Date.parse(receipt.takenAt);
        // A photo taken after the shipper closed only tells that the queue was sent.
        if (shipperClosedAt !== undefined && takenAt > shipperClosedAt) {
          await this.decideShipperClose(tx, tracked, true);
          return;
        }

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
        await this.storage.put(key, photo);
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
        const endedAt = Math.min(Math.max(takenAt, startedAt), shipperClosedAt ?? tracked.now);
        // The app sends every point before the photo, so on a pending load it also confirms it.
        const synced = shipperClosedAt !== undefined;
        await this.close(tx, tracked, "receipt", endedAt, () => receipt, synced);
      });
    } catch (error) {
      if (stored !== null) await this.storage.delete(stored);
      throw error;
    }
    return this.driverLoads.current(driverId);
  }

  /**
   * The shipper confirms the delivery, only during tracking. The load ends now; the driver is still
   * measured, once the phone has synced.
   */
  async byShipper(shipperId: string, loadId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const load = await this.lock(tx, and(eq(loads.id, loadId), eq(loads.shipperId, shipperId)));
      if (!load) throw notFound();
      if (load.status === "closed" && load.closedBy !== null) return;
      if (load.status !== "tracking") throw notClosable();
      if (load.shipperClosedAt) return;
      if (load.trackingStartedAt && load.now > trackingLimit(load.trackingStartedAt)) {
        throw notClosable();
      }
      // The database stamps its own time over this one.
      const [pending] = await tx
        .update(loads)
        .set({ shipperClosedAt: sql`now()` })
        .where(eq(loads.id, loadId))
        .returning({ at: loads.shipperClosedAt });
      if (!pending?.at) throw new Error("load not marked as closed");
      await this.discardPointsAfter(tx, loadId, pending.at);
    });
  }

  /** The driver's phone has nothing else to send: judge the load the shipper closed. */
  async bySync(driverId: string, loadId: string): Promise<DriverActiveLoad> {
    await this.database.db.transaction(async (tx) => {
      const load = await this.lockForDriver(tx, driverId, loadId);
      if (load?.status === "closed" && load.trackingStartedAt) return;
      if (load?.status !== "tracking") throw notFound();
      if (!load.shipperClosedAt) throw notClosable();
      await this.decideShipperClose(tx, load as TrackedLoad, true);
    });
    return this.driverLoads.current(driverId);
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
      await this.discardPointsAfter(tx, loadId, end);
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

  /** Judges with what there is the loads whose phone did not sync within the deadline. */
  async decideOverdue(): Promise<void> {
    const deadline = sql`now() - make_interval(hours => ${RULES.SYNC_DEADLINE_HOURS})`;
    const overdue = and(eq(loads.status, "tracking"), lte(loads.shipperClosedAt, deadline));
    const rows = await this.database.db.select({ id: loads.id }).from(loads).where(overdue);
    for (const { id } of rows) {
      try {
        await this.database.db.transaction(async (tx) => {
          // Read again under the lock: a sync may have decided it meanwhile.
          const load = await this.lock(tx, and(eq(loads.id, id), overdue));
          if (load) await this.decideShipperClose(tx, load as TrackedLoad, false);
        });
      } catch (error) {
        this.logger.error(describeError(error)); // one load never holds back the others
      }
    }
  }

  /**
   * No receipt nor confirmation within the maximum tracking: `unproven_delivery`, ending at that
   * limit (section 6.4). It is only decided after the sync window, so a photo taken in time and
   * uploaded late still counts (offline first). A load the shipper closed is not one of these:
   * `decideOverdue` judges it.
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

  private async decideShipperClose(tx: DbExecutor, load: TrackedLoad, synced: boolean) {
    if (!load.shipperClosedAt) throw new Error("load not closed by the shipper");
    const dropoff = { lat: load.dropoffLat, lng: load.dropoffLng };
    // No photo says where the truck is: a last point near the destination counts as parked there
    // (an imprecise address); farther away, the truck is taken to have moved on to it.
    await this.close(
      tx,
      load,
      "shipper",
      load.shipperClosedAt.getTime(),
      (last) =>
        last && distanceMeters(last, dropoff) <= RULES.RECEIPT_MAX_DISTANCE_METERS ? last : dropoff,
      synced,
    );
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
    synced: boolean,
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
    await this.discardPointsAfter(tx, load.id, new Date(endedAt));
    await tx
      .update(loads)
      .set({
        status: "closed",
        outcome: coverage >= RULES.MIN_COVERAGE_PERCENT ? "completed" : "low_coverage",
        closedAt: new Date(endedAt),
        closedBy,
        coveragePercent: coverage,
        ...(synced && { pointsSyncedAt: sql`now()` }),
      })
      .where(eq(loads.id, load.id));
  }
}
