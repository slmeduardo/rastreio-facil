import { distanceMeters, type LoadLive, type Position, RULES } from "@rastreio/shared";
import { coveragePercent, STATIONARY_METERS } from "./coverage.js";
import { TRACKING_CLOCK_SKEW_MS } from "./tracking-limits.js";

export interface LivePoint extends Position {
  at: number;
}

export interface LiveNumbersInput {
  startedAt: number;
  now: number;
  /** By device time, in any order. */
  points: readonly LivePoint[];
  dropoff: Position;
}

const QUIET_MS = RULES.SIGNAL_QUIET_MINUTES * 60_000;

/**
 * The live summary of a load in tracking (sections 6.2 and 7): straight-line kilometres left,
 * coverage until the last point, silence and a stop at the same place.
 */
export function liveNumbers(input: LiveNumbersInput): LoadLive {
  const { startedAt, now, points, dropoff } = input;
  // The same window the upload accepts: the phone clock may be a few minutes off.
  const sorted = points
    .filter(
      (point) =>
        point.at >= startedAt - TRACKING_CLOCK_SKEW_MS && point.at <= now + TRACKING_CLOCK_SKEW_MS,
    )
    .sort((a, b) => a.at - b.at);
  const coverage = coveragePercent({ startedAt, endedAt: now, points: sorted, endPosition: null });
  const latest = sorted[sorted.length - 1];

  if (!latest) {
    return {
      lastSignalAt: null,
      remainingKm: null,
      coveragePercent: coverage,
      quietSince: now - startedAt >= QUIET_MS ? new Date(startedAt).toISOString() : null,
      stoppedSince: null,
    };
  }

  const lastSignalAt = new Date(latest.at).toISOString();
  const remainingKm = Math.round((distanceMeters(latest, dropoff) / 1000) * 10) / 10;
  const quietSince = now - latest.at >= QUIET_MS ? lastSignalAt : null;

  let oldestStopped = sorted.length - 1;
  for (let index = oldestStopped - 1; index >= 0; index -= 1) {
    const point = sorted[index];
    if (!point || distanceMeters(point, latest) >= STATIONARY_METERS) break;
    oldestStopped = index;
  }
  const stopped = sorted[oldestStopped];
  const stoppedSince =
    stopped && latest.at - stopped.at >= QUIET_MS ? new Date(stopped.at).toISOString() : null;

  return { lastSignalAt, remainingKm, coveragePercent: coverage, quietSince, stoppedSince };
}
