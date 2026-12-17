import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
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
import { and, eq, getTableColumns, gt, isNull, sql } from "drizzle-orm";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { deliveryReceipts, loads, trackingPoints, users } from "../db/schema.js";
import { coveragePercent } from "./coverage.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { ReceiptStorage } from "./receipt-storage.js";
import { TRACKING_CLOCK_SKEW_MS } from "./tracking-limits.js";

type TrackedLoad = typeof loads.$inferSelect & { trackingStartedAt: Date; now: number };

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

function invalidReceipt(): BadRequestException {
  const body: ApiError = { code: "invalid_receipt" };
  return new BadRequestException(body);
}

const isJpeg = (photo: Buffer) => photo[0] === 0xff && photo[1] === 0xd8 && photo[2] === 0xff;

/**
 * Closes a tracked load (sections 6.4, 7 and 8). The row lock on the load makes the receipt and the
 * shipper's confirmation take turns, and the database never lets a closed load change: one outcome,
 * decided once. Never log a position.
 */
@Injectable()
export class LoadClosingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly driverLoads: DriverLoadsService,
    private readonly storage: ReceiptStorage,
  ) {}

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
        // Lock order of every flow: `users`, then the load.
        const [user] = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.id, driverId), isNull(users.deletedAt)))
          .for("no key update");
        if (!user) {
          const body: ApiError = { code: "unauthorized" };
          throw new UnauthorizedException(body);
        }
        const load = await this.lock(tx, and(eq(loads.id, loadId), eq(loads.driverId, driverId)));
        if (load?.status === "closed" && load.trackingStartedAt) return;
        if (load?.status !== "tracking") throw notFound();
        const tracked = load as TrackedLoad;

        if (photo.length > RECEIPT_MAX_BYTES || !isJpeg(photo)) throw invalidReceipt();
        const takenAt = Date.parse(receipt.takenAt);
        const startedAt = tracked.trackingStartedAt.getTime();
        if (
          takenAt < startedAt - TRACKING_CLOCK_SKEW_MS ||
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
        const endedAt = Math.min(Math.max(takenAt, startedAt), tracked.now);
        await this.close(tx, tracked, "receipt", endedAt, () => receipt);
      });
    } catch (error) {
      if (stored !== null) await this.storage.delete(stored);
      throw error;
    }
    return this.driverLoads.current(driverId);
  }

  /** The shipper confirms the delivery, only during tracking. The driver is still measured. */
  async byShipper(shipperId: string, loadId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const load = await this.lock(tx, and(eq(loads.id, loadId), eq(loads.shipperId, shipperId)));
      if (!load) throw notFound();
      if (load.status === "closed" && load.closedBy !== null) return;
      if (load.status !== "tracking") {
        const body: ApiError = { code: "load_not_closable" };
        throw new ConflictException(body);
      }
      const tracked = load as TrackedLoad;
      const dropoff = { lat: tracked.dropoffLat, lng: tracked.dropoffLng };
      // No photo says where the truck is: a last point near the destination counts as parked there
      // (an imprecise address); farther away, the truck is taken to have moved on to it.
      await this.close(tx, tracked, "shipper", tracked.now, (last) =>
        last && distanceMeters(last, dropoff) <= RULES.RECEIPT_MAX_DISTANCE_METERS ? last : dropoff,
      );
    });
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
    // Nothing recorded after the end of the load is kept (section 6.3).
    await tx
      .delete(trackingPoints)
      .where(
        and(eq(trackingPoints.loadId, load.id), gt(trackingPoints.recordedAt, new Date(endedAt))),
      );
    await tx
      .update(loads)
      .set({
        status: "closed",
        outcome: coverage >= RULES.MIN_COVERAGE_PERCENT ? "completed" : "low_coverage",
        closedAt: new Date(endedAt),
        closedBy,
        coveragePercent: coverage,
      })
      .where(eq(loads.id, load.id));
  }
}
