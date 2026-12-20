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
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { ThrottleService } from "../auth/throttle.service.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { loads, trackingPoints, users } from "../db/schema.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { liveCoveragePercent, readLiveCoverageHoles } from "./live-coverage.js";
import { liveNumbers } from "./live-numbers.js";
import { trackingLimit } from "./load-closing.service.js";
import {
  TRACKING_CLOCK_SKEW_MS,
  TRACKING_POINT_STEP_MS,
  TRACKING_READ_MAX_POINTS,
  trackingEndsAt,
} from "./tracking-limits.js";

/** The same answer for a load that does not exist, is someone else's or is not in the right state. */
function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

export interface TrackingPointReading {
  recordedAt: Date;
  lat: number;
  lng: number;
}

/**
 * The newest points of each load in `loadIds`, oldest first, within the same limit as `view`.
 * Shared by the tracking view and the shipper's load list so both read the points the same way.
 */
export async function readNewestTrackingPoints(
  executor: DbExecutor,
  loadIds: readonly string[],
): Promise<Map<string, TrackingPointReading[]>> {
  const byLoad = new Map<string, TrackingPointReading[]>();
  if (loadIds.length === 0) return byLoad;

  const ranked = executor
    .select({
      loadId: trackingPoints.loadId,
      recordedAt: trackingPoints.recordedAt,
      lat: trackingPoints.lat,
      lng: trackingPoints.lng,
      rank: sql<number>`row_number() over (partition by ${trackingPoints.loadId} order by ${trackingPoints.recordedAt} desc)`.as(
        "rank",
      ),
    })
    .from(trackingPoints)
    .innerJoin(loads, eq(loads.id, trackingPoints.loadId))
    .where(and(inArray(trackingPoints.loadId, [...loadIds]), eq(loads.status, "tracking")))
    .as("ranked");

  const newestFirst = await executor
    .select({
      loadId: ranked.loadId,
      recordedAt: ranked.recordedAt,
      lat: ranked.lat,
      lng: ranked.lng,
    })
    .from(ranked)
    .where(sql`${ranked.rank} <= ${TRACKING_READ_MAX_POINTS}`)
    .orderBy(asc(ranked.loadId), desc(ranked.recordedAt));

  for (const { loadId, recordedAt, lat, lng } of newestFirst) {
    const points = byLoad.get(loadId) ?? [];
    points.push({ recordedAt, lat, lng });
    byLoad.set(loadId, points);
  }
  for (const points of byLoad.values()) points.reverse();
  return byLoad;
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
   * Stores a batch from the driver of a load in tracking. `recordedAt` is rounded down to the 10 s
   * step, so the primary key (same load and rounded device time) keeps only the first point of each
   * step and a retry is harmless (part 22). Old points are welcome (offline queue); those recorded
   * before the start or in the future are dropped, never stored (section 6.3).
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
          now: sql<number>`(extract(epoch from now()) * 1000)::float8`,
        })
        .from(loads)
        .where(
          and(eq(loads.id, loadId), eq(loads.driverId, driver.id), eq(loads.status, "tracking")),
        )
        .for("share");
      if (!load?.startedAt) throw notFound();
      const from = load.startedAt.getTime() - TRACKING_CLOCK_SKEW_MS;
      // Nothing recorded in the future, or past the maximum, is stored.
      const to = Math.min(load.now + TRACKING_CLOCK_SKEW_MS, trackingLimit(load.startedAt));
      const rows = points.flatMap((point) => {
        const time = new Date(point.recordedAt).getTime();
        if (time < from || time > to) return [];
        const recordedAt = new Date(
          Math.floor(time / TRACKING_POINT_STEP_MS) * TRACKING_POINT_STEP_MS,
        );
        return [{ ...point, loadId, recordedAt }];
      });
      if (rows.length > 0) await tx.insert(trackingPoints).values(rows).onConflictDoNothing();
      return { accepted: rows.length, ignored: points.length - rows.length };
    });
  }

  /** Only the shipper of the load, and only until it ends (section 6.3). */
  async view(shipperId: string, loadId: string): Promise<LoadTracking> {
    const visible = and(
      eq(loads.id, loadId),
      eq(loads.shipperId, shipperId),
      eq(loads.status, "tracking"),
    );
    const [load] = await this.database.db
      .select({
        startedAt: loads.trackingStartedAt,
        dropoffLat: loads.dropoffLat,
        dropoffLng: loads.dropoffLng,
        now: sql<number>`(extract(epoch from now()) * 1000)::float8`,
      })
      .from(loads)
      .where(visible);
    if (!load?.startedAt) throw notFound();
    // The condition is repeated: nothing is returned if the load closes between the two reads.
    const startedAt = load.startedAt.getTime();
    const coverageNow = Math.min(load.now, trackingEndsAt(load.startedAt).getTime());
    const [pointsByLoad, holesByLoad] = await Promise.all([
      readNewestTrackingPoints(this.database.db, [loadId]),
      readLiveCoverageHoles(this.database.db, [{ loadId, startedAt, now: coverageNow }]),
    ]);
    const points = pointsByLoad.get(loadId) ?? [];
    const holes = holesByLoad.get(loadId);
    const live = liveNumbers({
      startedAt,
      now: load.now,
      points: points.map((point) => ({
        at: point.recordedAt.getTime(),
        lat: point.lat,
        lng: point.lng,
      })),
      dropoff: { lat: load.dropoffLat, lng: load.dropoffLng },
      coveragePercent: liveCoveragePercent({
        startedAt,
        now: coverageNow,
        firstAt: holes?.firstAt ?? null,
        lastAt: holes?.lastAt ?? null,
        gaps: holes?.gaps ?? [],
      }),
    });
    return {
      startedAt: load.startedAt.toISOString(),
      ...live,
      points: points.map((point) => ({
        recordedAt: point.recordedAt.toISOString(),
        lat: point.lat,
        lng: point.lng,
      })),
    };
  }
}
