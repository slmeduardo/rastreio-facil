import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { distanceMeters, RULES } from "@rastreio/shared";
import { and, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { installationHash } from "../auth/installation-hash.js";
import { resolveThrottleKeySecret } from "../auth/throttle.service.js";
import { PeriodicTask } from "../common/periodic-task.js";
import type { Env } from "../config/env.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import {
  deliveryReceipts,
  fraudFlags,
  LOAD_CODE_REVOKERS,
  loadCodes,
  loads,
  routeSummaries,
  trackingPoints,
} from "../db/schema.js";

const FRAUD_FLAGS_EVERY_MS = 24 * 60 * 60_000;
/**
 * Loads closed within this window are scanned: a daily run never misses one. Tracking lasts up to
 * 96 h and a receipt taken within 96 h of its end can be uploaded later; `closed_at = takenAt`, so
 * 96 h + 96 h plus a margin: 10 days.
 */
const SCAN_DAYS = 10;
/** Bounded page size of the shared-device aggregate (never loads every installation at once). */
const SHARED_DEVICE_BATCH = 500;

type FraudFlagInsert = typeof fraudFlags.$inferInsert;

interface PointRow {
  loadId: string;
  recordedAt: Date;
  lat: number;
  lng: number;
  isMocked: boolean;
}

/**
 * Daily anti-fraud signals (part 09; sections 4.2 and 11). Append-only records for support; never
 * changes money. Each signal is recorded once thanks to `dedupe_key` (ON CONFLICT DO NOTHING):
 * load signals by load, repeated pairs / many releases once per ISO week of the run, and shared
 * devices once per installation per month (the key hashes the installation id; details keep only
 * the short id). Only recent data is scanned (loads closed in the last 10 days, pairs and shared
 * devices in 30 days, releases in 7 days).
 */
@Injectable()
export class FraudFlagsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(FraudFlagsService.name);
  private readonly daily = new PeriodicTask(() => this.run(), FRAUD_FLAGS_EVERY_MS, this.logger);
  private readonly secret: string;

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<Env, true>,
  ) {
    this.secret = resolveThrottleKeySecret(
      config.get("THROTTLE_KEY_SECRET", { infer: true }),
      (message) => this.logger.warn(message),
    );
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.daily.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.daily.stop();
  }

  async run(): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const [clock] = await tx.execute<{ week: string; month: string }>(
        sql`select to_char(date_trunc('week', now()), 'YYYY-MM-DD') as week, to_char(date_trunc('month', now()), 'YYYY-MM') as month`,
      );
      const week = clock?.week;
      const month = clock?.month;
      if (week === undefined || month === undefined) throw new Error("query returned no row");
      const flags = await this.collect(tx, week);
      if (flags.length > 0) {
        await tx
          .insert(fraudFlags)
          .values(flags)
          .onConflictDoNothing({ target: fraudFlags.dedupeKey });
      }
      await this.collectSharedDevices(tx, month);
    });
  }

  private async collect(tx: DbExecutor, week: string): Promise<FraudFlagInsert[]> {
    const flags: FraudFlagInsert[] = [];
    const recent = await tx
      .select({
        id: loads.id,
        shipperId: loads.shipperId,
        driverId: loads.driverId,
        outcome: loads.outcome,
        closedBy: loads.closedBy,
        trackingStartedAt: loads.trackingStartedAt,
        pickupLat: loads.pickupLat,
        pickupLng: loads.pickupLng,
        dropoffLat: loads.dropoffLat,
        dropoffLng: loads.dropoffLng,
        receiptTakenAt: deliveryReceipts.takenAt,
        receiptIsMocked: deliveryReceipts.isMocked,
        receiptDriverId: deliveryReceipts.driverId,
      })
      .from(loads)
      .leftJoin(deliveryReceipts, eq(deliveryReceipts.loadId, loads.id))
      .where(
        and(
          eq(loads.status, "closed"),
          gte(loads.closedAt, sql`now() - make_interval(days => ${SCAN_DAYS})`),
        ),
      );
    const ids = recent.map((row) => row.id);
    const points =
      ids.length === 0
        ? []
        : await tx
            .select({
              loadId: trackingPoints.loadId,
              recordedAt: trackingPoints.recordedAt,
              lat: trackingPoints.lat,
              lng: trackingPoints.lng,
              isMocked: trackingPoints.isMocked,
            })
            .from(trackingPoints)
            .where(inArray(trackingPoints.loadId, ids))
            .orderBy(trackingPoints.loadId, trackingPoints.recordedAt);
    const summaries =
      ids.length === 0
        ? []
        : await tx
            .select({
              loadId: routeSummaries.loadId,
              pointCount: routeSummaries.pointCount,
              mockedCount: routeSummaries.mockedCount,
              distanceMeters: routeSummaries.distanceMeters,
            })
            .from(routeSummaries)
            .where(inArray(routeSummaries.loadId, ids));

    const pointsByLoad = new Map<string, PointRow[]>();
    for (const point of points) {
      const list = pointsByLoad.get(point.loadId);
      if (list) list.push(point);
      else pointsByLoad.set(point.loadId, [point]);
    }
    const summaryByLoad = new Map(summaries.map((summary) => [summary.loadId, summary]));

    for (const row of recent) {
      const userId = row.driverId ?? row.receiptDriverId;
      const loadPoints = pointsByLoad.get(row.id) ?? [];
      const summary = summaryByLoad.get(row.id);
      const totalPoints = loadPoints.length > 0 ? loadPoints.length : (summary?.pointCount ?? 0);
      const mockedPoints =
        loadPoints.length > 0
          ? loadPoints.filter((point) => point.isMocked).length
          : (summary?.mockedCount ?? 0);
      const receiptMocked = row.receiptIsMocked === true;
      const mockedPercentExceeded =
        totalPoints > 0 && mockedPoints * 100 > RULES.FRAUD_MOCKED_POINTS_PERCENT * totalPoints;
      if (receiptMocked || mockedPercentExceeded) {
        flags.push({
          kind: "mocked_location",
          dedupeKey: `mocked_location:${row.id}`,
          loadId: row.id,
          userId,
          details: { receiptMocked, mockedPoints, totalPoints },
        });
      }

      if (row.receiptTakenAt !== null && row.trackingStartedAt !== null) {
        const seconds = Math.floor(
          (row.receiptTakenAt.getTime() - row.trackingStartedAt.getTime()) / 1000,
        );
        if (seconds < RULES.FRAUD_FAST_RECEIPT_MINUTES * 60) {
          flags.push({
            kind: "fast_receipt",
            dedupeKey: `fast_receipt:${row.id}`,
            loadId: row.id,
            userId,
            details: { seconds },
          });
        }
      }

      if (row.outcome === "completed" && row.closedBy === "receipt") {
        let trackedMeters = 0;
        let noPoints = false;
        if (loadPoints.length > 0) {
          let total = 0;
          for (let index = 1; index < loadPoints.length; index++) {
            const before = loadPoints[index - 1];
            const after = loadPoints[index];
            if (before && after) total += distanceMeters(before, after);
          }
          trackedMeters = total;
        } else if (summary !== undefined && summary.pointCount > 0) {
          trackedMeters = summary.distanceMeters;
        } else {
          // Completed by receipt without a single tracked point: zero tracked distance.
          noPoints = true;
        }
        const straightLineMeters = distanceMeters(
          { lat: row.pickupLat, lng: row.pickupLng },
          { lat: row.dropoffLat, lng: row.dropoffLng },
        );
        if (trackedMeters < (straightLineMeters * RULES.FRAUD_SHORT_TRIP_PERCENT) / 100) {
          flags.push({
            kind: "short_trip",
            dedupeKey: `short_trip:${row.id}`,
            loadId: row.id,
            userId,
            details: {
              trackedMeters: Math.round(trackedMeters),
              straightLineMeters: Math.round(straightLineMeters),
              ...(noPoints ? { reason: "no_points" } : {}),
            },
          });
        }
      }
    }

    const pairs = await tx
      .select({
        shipperId: loads.shipperId,
        driverId: loads.driverId,
        count: sql<number>`count(*)::int`,
      })
      .from(loads)
      .where(
        and(
          eq(loads.status, "closed"),
          eq(loads.outcome, "completed"),
          isNotNull(loads.driverId),
          gte(
            loads.closedAt,
            sql`now() - make_interval(days => ${RULES.FRAUD_REPEATED_PAIR_DAYS})`,
          ),
        ),
      )
      .groupBy(loads.shipperId, loads.driverId)
      .having(sql`count(*) >= ${RULES.FRAUD_REPEATED_PAIR_LOADS}`);
    for (const pair of pairs) {
      if (pair.driverId === null) continue;
      flags.push({
        kind: "repeated_pair",
        dedupeKey: `repeated_pair:${pair.shipperId}:${pair.driverId}:${week}`,
        loadId: null,
        userId: pair.driverId,
        otherUserId: pair.shipperId,
        details: { loads: pair.count },
      });
    }

    const releases = await tx
      .select({
        driverId: loadCodes.usedBy,
        count: sql<number>`count(*)::int`,
      })
      .from(loadCodes)
      .where(
        and(
          eq(loadCodes.status, "revoked"),
          isNotNull(loadCodes.usedBy),
          isNotNull(loadCodes.revokedAt),
          inArray(loadCodes.revokedBy, [...LOAD_CODE_REVOKERS]),
          gte(
            loadCodes.revokedAt,
            sql`now() - make_interval(days => ${RULES.FRAUD_RELEASES_DAYS})`,
          ),
        ),
      )
      .groupBy(loadCodes.usedBy)
      .having(sql`count(*) >= ${RULES.FRAUD_RELEASES}`);
    for (const release of releases) {
      if (release.driverId === null) continue;
      flags.push({
        kind: "many_releases",
        dedupeKey: `many_releases:${release.driverId}:${week}`,
        loadId: null,
        userId: release.driverId,
        details: { releases: release.count },
      });
    }

    return flags;
  }

  /**
   * Shared device: N accounts seen on the same installation in the last 30 days, once per
   * installation per month. The aggregate runs in SQL and is inserted page by page (bounded memory);
   * the dedupe key hashes the installation id and details keep only its 8-character short id.
   */
  private async collectSharedDevices(tx: DbExecutor, month: string): Promise<void> {
    let cursor: string | null = null;
    for (;;) {
      type SharedDeviceRow = {
        installation_id: string;
        accounts: number;
        user_ids: string;
      };
      const rows: SharedDeviceRow[] = await tx.execute<SharedDeviceRow>(sql`
        SELECT
          installation_id,
          count(DISTINCT user_id)::int AS accounts,
          string_agg(user_id::text, ',' ORDER BY user_id::text) AS user_ids
        FROM user_devices
        WHERE last_seen_at >= now() - make_interval(days => ${RULES.FRAUD_SHARED_DEVICE_DAYS})
          ${cursor === null ? sql`` : sql`AND installation_id > ${cursor}::uuid`}
        GROUP BY installation_id
        HAVING count(DISTINCT user_id) >= ${RULES.FRAUD_SHARED_DEVICE_ACCOUNTS}
        ORDER BY installation_id
        LIMIT ${SHARED_DEVICE_BATCH}
      `);
      if (rows.length === 0) return;
      const flags: FraudFlagInsert[] = rows.map((row: SharedDeviceRow) => {
        const userIds = row.user_ids.split(",");
        return {
          kind: "shared_device" as const,
          dedupeKey: `shared_device:${installationHash(this.secret, row.installation_id)}:${month}`,
          loadId: null,
          userId: userIds[0] ?? null,
          otherUserId: null,
          details: {
            accounts: row.accounts,
            userIds: row.user_ids,
            installationIdShort: row.installation_id.slice(0, 8),
          },
        };
      });
      await tx
        .insert(fraudFlags)
        .values(flags)
        .onConflictDoNothing({ target: fraudFlags.dedupeKey });
      const last: SharedDeviceRow | undefined = rows.at(-1);
      if (rows.length < SHARED_DEVICE_BATCH || last === undefined) return;
      cursor = last.installation_id;
    }
  }
}
