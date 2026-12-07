import { distanceMeters, type Position } from "@rastreio/shared";

/** Less than this between two positions means the truck stood still (section 7). */
export const STATIONARY_METERS = 300;
/** Time in motion without a point that still counts as covered (section 7). */
export const MOVING_GAP_ALLOWED_MS = 30 * 60_000;

/** Times are in milliseconds. */
export interface Interval {
  from: number;
  to: number;
}

export interface CoverageInput {
  startedAt: number;
  endedAt: number;
  /** By device time, in any order. Those outside the period are ignored. */
  points: readonly (Position & { at: number })[];
  /** Where the truck was at the end (the receipt photo). */
  endPosition: Position | null;
  /** When our server was down: discounted from the missing time. Must not overlap. */
  outages?: readonly Interval[];
}

/**
 * Tracking coverage (section 7) in whole percent, rounded down. A gap between two positions closer
 * than 300 m is a stop and counts entirely; otherwise only what exceeds 30 minutes is missing. The
 * position at the start is unknown, so the gap before the first point is treated as in motion.
 */
export function coveragePercent(input: CoverageInput): number {
  const { startedAt, endedAt, endPosition, outages = [] } = input;
  const duration = endedAt - startedAt;
  if (duration <= 0) return 100;

  const points = input.points
    .filter((point) => point.at >= startedAt && point.at <= endedAt)
    .sort((a, b) => a.at - b.at);
  const marks: { at: number; position: Position | null }[] = [
    { at: startedAt, position: null },
    ...points.map((point) => ({ at: point.at, position: point })),
    { at: endedAt, position: endPosition },
  ];

  let missing = 0;
  for (let i = 1; i < marks.length; i++) {
    const before = marks[i - 1];
    const after = marks[i];
    if (!before || !after) continue;
    const stopped =
      before.position !== null &&
      after.position !== null &&
      distanceMeters(before.position, after.position) < STATIONARY_METERS;
    if (stopped) continue;
    const from = before.at + MOVING_GAP_ALLOWED_MS;
    if (after.at <= from) continue;
    const down = outages.reduce(
      (total, outage) =>
        total + Math.max(0, Math.min(outage.to, after.at) - Math.max(outage.from, from)),
      0,
    );
    missing += Math.max(0, after.at - from - down);
  }
  return Math.floor(((duration - missing) * 100) / duration);
}
