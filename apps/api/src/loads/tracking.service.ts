import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  type ApiError,
  type AuthUser,
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverLoad,
  type LoadTracking,
  type SendPointsResponse,
  type TrackingPoint,
} from "@rastreio/shared";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { ThrottleService } from "../auth/throttle.service.js";
import { DatabaseService } from "../db/database.service.js";
import { loads, trackingPoints, users } from "../db/schema.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { trackingLimit } from "./load-closing.service.js";
import { TRACKING_CLOCK_SKEW_MS, TRACKING_READ_MAX_POINTS } from "./tracking-limits.js";

/** The same answer for a load that does not exist, is someone else's or is not in the right state. */
function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

/**
 * Tracking of a load (sections 6.1 to 6.3). Location is personal data: never put a point, or an
 * error built from one, in a log or a response other than the shipper's view.
 */
@Injectable()
export class TrackingService {
  constructor(
    private readonly database: DatabaseService,
    private readonly driverLoads: DriverLoadsService,
    private readonly throttle: ThrottleService,
  ) {}

  /** `linked → tracking` with the consent. Repeating it changes nothing. */
  start(driverId: string, loadId: string, consentVersion: string): Promise<DriverLoad> {
    return this.database.db.transaction(async (tx) => {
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
      const [load] = await tx
        .select({ status: loads.status })
        .from(loads)
        .where(and(eq(loads.id, loadId), eq(loads.driverId, driverId)))
        .for("update");
      if (load?.status !== "linked" && load?.status !== "tracking") throw notFound();
      if (load.status === "linked") {
        if (consentVersion !== CURRENT_TRACKING_CONSENT_VERSION) {
          const body: ApiError = { code: "consent_outdated" };
          throw new ConflictException(body);
        }
        await tx
          .update(loads)
          .set({
            status: "tracking",
            trackingStartedAt: sql`now()`,
            trackingConsentVersion: consentVersion,
            trackingConsentAt: sql`now()`,
          })
          .where(eq(loads.id, loadId));
      }
      const active = await this.driverLoads.active(driverId, tx);
      if (!active) throw new Error("tracked load not found");
      return active;
    });
  }

  /**
   * Stores a batch from the driver of a load in tracking. A point already stored (same load and
   * device time) is kept as it was, so a retry is harmless. Old points are welcome (offline queue);
   * those recorded before the start or in the future are dropped, never stored (section 6.3).
   */
  async addPoints(
    driver: AuthUser,
    loadId: string,
    points: TrackingPoint[],
    ip: string,
  ): Promise<SendPointsResponse> {
    await this.throttle.hit("tracking_points_email", { email: driver.email, ip });
    return this.database.db.transaction(async (tx) => {
      // The lock keeps the load in tracking until the points are in.
      const [load] = await tx
        .select({
          startedAt: loads.trackingStartedAt,
          shipperClosedAt: loads.shipperClosedAt,
          now: sql<number>`(extract(epoch from now()) * 1000)::float8`,
        })
        .from(loads)
        .where(
          and(eq(loads.id, loadId), eq(loads.driverId, driver.id), eq(loads.status, "tracking")),
        )
        .for("share");
      if (!load?.startedAt) throw notFound();
      const from = load.startedAt.getTime() - TRACKING_CLOCK_SKEW_MS;
      // Nothing recorded after the shipper closed the load, or past the maximum, is stored.
      const to = Math.min(
        load.shipperClosedAt?.getTime() ?? load.now + TRACKING_CLOCK_SKEW_MS,
        trackingLimit(load.startedAt),
      );
      const rows = points.flatMap((point) => {
        const recordedAt = new Date(point.recordedAt);
        const time = recordedAt.getTime();
        if (time < from || time > to) return [];
        return [{ ...point, loadId, recordedAt }];
      });
      if (rows.length > 0) await tx.insert(trackingPoints).values(rows).onConflictDoNothing();
      return {
        accepted: rows.length,
        ignored: points.length - rows.length,
        ...(load.shipperClosedAt && { shipperClosedAt: load.shipperClosedAt.toISOString() }),
      };
    });
  }

  /** Only the shipper of the load, and only until it ends (section 6.3). */
  async view(shipperId: string, loadId: string): Promise<LoadTracking> {
    const visible = and(
      eq(loads.id, loadId),
      eq(loads.shipperId, shipperId),
      eq(loads.status, "tracking"),
      isNull(loads.shipperClosedAt),
    );
    const [load] = await this.database.db
      .select({ startedAt: loads.trackingStartedAt })
      .from(loads)
      .where(visible);
    if (!load?.startedAt) throw notFound();
    // The condition is repeated: nothing is returned if the load closes between the two reads.
    const newestFirst = await this.database.db
      .select({
        recordedAt: trackingPoints.recordedAt,
        lat: trackingPoints.lat,
        lng: trackingPoints.lng,
      })
      .from(trackingPoints)
      .innerJoin(loads, eq(loads.id, trackingPoints.loadId))
      .where(visible)
      .orderBy(desc(trackingPoints.recordedAt))
      .limit(TRACKING_READ_MAX_POINTS);
    return {
      startedAt: load.startedAt.toISOString(),
      lastSignalAt: newestFirst[0]?.recordedAt.toISOString() ?? null,
      remainingKm: null,
      coveragePercent: 0,
      quietSince: null,
      stoppedSince: null,
      points: newestFirst
        .reverse()
        .map((point) => ({ ...point, recordedAt: point.recordedAt.toISOString() })),
    };
  }
}
