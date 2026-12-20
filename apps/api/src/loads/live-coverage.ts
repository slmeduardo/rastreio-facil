import { distanceMeters, type Position } from "@rastreio/shared";
import { sql } from "drizzle-orm";
import type { DbExecutor } from "../db/database.service.js";
import { MOVING_GAP_ALLOWED_MS, STATIONARY_METERS } from "./coverage.js";

/** One load and the period its live coverage is measured over. Times are in milliseconds. */
export interface LiveCoverageWindow {
  loadId: string;
  startedAt: number;
  now: number;
}

/** Two consecutive points of the load that are more than 30 minutes apart. */
export interface LiveCoverageGap {
  fromAt: number;
  from: Position;
  toAt: number;
  to: Position;
}

/**
 * What the database returns for each load: the first and last point in `[startedAt, now]` and the
 * consecutive pairs farther apart than the allowed moving gap. Loads without any point are absent.
 */
export interface LiveCoverageHoles {
  firstAt: number | null;
  lastAt: number | null;
  gaps: LiveCoverageGap[];
}

export interface LiveCoverageInput extends LiveCoverageHoles {
  startedAt: number;
  now: number;
}

type HoleRow = {
  load_id: string;
  at_ms: number;
  lat: number;
  lng: number;
  prev_at_ms: number | null;
  prev_lat: number | null;
  prev_lng: number | null;
  first_at_ms: number;
  last_at_ms: number;
};

/**
 * Reads only the holes of a set of loads in tracking, in one query: the first point of each load
 * (with its first and last times) plus every consecutive pair farther apart than 30 minutes, with
 * both positions. The primary key `(load_id, recorded_at)` serves the per-load range scan.
 */
export async function readLiveCoverageHoles(
  executor: DbExecutor,
  windows: readonly LiveCoverageWindow[],
): Promise<Map<string, LiveCoverageHoles>> {
  const byLoad = new Map<string, LiveCoverageHoles>();
  if (windows.length === 0) return byLoad;

  const values = sql.join(
    windows.map(
      (window) => sql`(${window.loadId}::uuid, ${window.startedAt}::float8, ${window.now}::float8)`,
    ),
    sql`, `,
  );
  const allowedSeconds = MOVING_GAP_ALLOWED_MS / 1000;
  const rows = await executor.execute<HoleRow>(sql`
    WITH windows(load_id, started_ms, now_ms) AS MATERIALIZED (
      SELECT w.load_id, w.started_ms, w.now_ms
      FROM (VALUES ${values}) w(load_id, started_ms, now_ms)
      INNER JOIN loads l ON l.id = w.load_id AND l.status = 'tracking'
    ),
    ordered AS (
      SELECT
        tp.load_id,
        tp.recorded_at,
        tp.lat,
        tp.lng,
        lag(tp.recorded_at) OVER w AS prev_recorded_at,
        lag(tp.lat) OVER w AS prev_lat,
        lag(tp.lng) OVER w AS prev_lng,
        min(tp.recorded_at) OVER (PARTITION BY tp.load_id) AS first_recorded_at,
        max(tp.recorded_at) OVER (PARTITION BY tp.load_id) AS last_recorded_at
      FROM tracking_points tp
      INNER JOIN windows win ON win.load_id = tp.load_id
      WHERE tp.recorded_at >= to_timestamp(win.started_ms / 1000)
        AND tp.recorded_at <= to_timestamp(win.now_ms / 1000)
      WINDOW w AS (PARTITION BY tp.load_id ORDER BY tp.recorded_at)
    )
    SELECT
      load_id,
      (extract(epoch FROM recorded_at) * 1000)::float8 AS at_ms,
      lat,
      lng,
      (extract(epoch FROM prev_recorded_at) * 1000)::float8 AS prev_at_ms,
      prev_lat,
      prev_lng,
      (extract(epoch FROM first_recorded_at) * 1000)::float8 AS first_at_ms,
      (extract(epoch FROM last_recorded_at) * 1000)::float8 AS last_at_ms
    FROM ordered
    WHERE prev_recorded_at IS NULL
       OR recorded_at > prev_recorded_at + make_interval(secs => ${allowedSeconds})
    ORDER BY load_id, recorded_at
  `);

  for (const row of rows) {
    const holes = byLoad.get(row.load_id) ?? { firstAt: null, lastAt: null, gaps: [] };
    holes.firstAt = Math.trunc(row.first_at_ms);
    holes.lastAt = Math.trunc(row.last_at_ms);
    if (row.prev_at_ms !== null && row.prev_lat !== null && row.prev_lng !== null) {
      holes.gaps.push({
        fromAt: Math.trunc(row.prev_at_ms),
        from: { lat: row.prev_lat, lng: row.prev_lng },
        toAt: Math.trunc(row.at_ms),
        to: { lat: row.lat, lng: row.lng },
      });
    }
    byLoad.set(row.load_id, holes);
  }
  return byLoad;
}

/**
 * The same account as `coveragePercent` for a load in tracking (`endPosition` null, no outages),
 * from the holes: a stop closer than 300 m counts entirely; a moving gap only loses what exceeds
 * 30 minutes; before the first point is motion; with no points the whole period minus 30 minutes
 * is missing. Whole percent, rounded down.
 */
export function liveCoveragePercent({
  startedAt,
  now,
  firstAt,
  lastAt,
  gaps,
}: LiveCoverageInput): number {
  const duration = now - startedAt;
  if (duration <= 0) return 100;

  let missing = 0;
  if (firstAt === null || lastAt === null) {
    missing = Math.max(0, now - (startedAt + MOVING_GAP_ALLOWED_MS));
  } else {
    missing += Math.max(0, firstAt - (startedAt + MOVING_GAP_ALLOWED_MS));
    for (const gap of gaps) {
      if (distanceMeters(gap.from, gap.to) < STATIONARY_METERS) continue;
      const from = gap.fromAt + MOVING_GAP_ALLOWED_MS;
      if (gap.toAt > from) missing += gap.toAt - from;
    }
    // The live load has no final position: the gap after the last point is motion.
    missing += Math.max(0, now - (lastAt + MOVING_GAP_ALLOWED_MS));
  }
  return Math.floor(((duration - missing) * 100) / duration);
}
