import { describe, expect, it } from "vitest";
import { type LiveCoverageGap, liveCoveragePercent } from "./live-coverage.js";
import { type LivePoint, liveNumbers } from "./live-numbers.js";

const MIN = 60_000;
const T = (minutes: number) => minutes * MIN;
const iso = (minutes: number) => new Date(T(minutes)).toISOString();
const point = (minutes: number, lat = 0, lng = 0): LivePoint => ({
  at: T(minutes),
  lat,
  lng,
});

function coverageOf(now: number, points: readonly LivePoint[]): number {
  const inWindow = points
    .filter((candidate) => candidate.at >= 0 && candidate.at <= now)
    .sort((a, b) => a.at - b.at);
  const gaps: LiveCoverageGap[] = [];
  let previous: LivePoint | undefined;
  for (const current of inWindow) {
    if (previous !== undefined) {
      gaps.push({ fromAt: previous.at, from: previous, toAt: current.at, to: current });
    }
    previous = current;
  }
  return liveCoveragePercent({
    startedAt: 0,
    now,
    firstAt: inWindow[0]?.at ?? null,
    lastAt: inWindow[inWindow.length - 1]?.at ?? null,
    gaps,
  });
}

const run = (nowMinutes: number, points: LivePoint[], dropoff = { lat: 0, lng: 0 }) => {
  const now = T(nowMinutes);
  return liveNumbers({
    startedAt: 0,
    now,
    points,
    dropoff,
    coveragePercent: coverageOf(now, points),
  });
};

describe("liveNumbers (section 6.2)", () => {
  it("has no numbers before the first point", () => {
    expect(run(10, [], { lat: 1, lng: 0 })).toEqual({
      lastSignalAt: null,
      remainingKm: null,
      coveragePercent: 100,
      quietSince: null,
      stoppedSince: null,
    });
  });

  it("uses the most recent point, in any order, and rounds km to one decimal", () => {
    const live = run(30, [point(20, 1, 0), point(5, 0.5, 0)], { lat: 2, lng: 0 });

    expect(live.lastSignalAt).toBe(iso(20));
    // One degree of latitude is about 111.2 km.
    expect(live.remainingKm).toBe(111.2);
    expect(run(30, [point(20)])).toMatchObject({ lastSignalAt: iso(20), remainingKm: 0 });
  });

  it("waits 15 minutes without a new point and reports the last one", () => {
    expect(run(25, [point(10)])).toMatchObject({ quietSince: iso(10) });
    expect(run(25 - 1 / MIN, [point(10)]).quietSince).toBeNull();
  });

  it("counts the silence from the tracking start when no point ever arrived", () => {
    expect(run(15, []).quietSince).toBe(iso(0));
    expect(run(15 - 1 / MIN, []).quietSince).toBeNull();
  });

  it("marks a stop when the newest points stay within 300 m for 15 minutes", () => {
    // About 111 m per 0.001 degree of latitude.
    const live = run(30, [point(0), point(10, 0.001), point(20, 0.002)]);
    expect(live.stoppedSince).toBe(iso(0));
    expect(run(14, [point(0), point(14, 0.001)]).stoppedSince).toBeNull();
    expect(run(15, [point(0), point(15, 0.001)]).stoppedSince).toBe(iso(0));
  });

  it("starts the stop after the last point farther than 300 m from the newest", () => {
    const live = run(30, [point(0, 0.01), point(10, 0), point(20, 0.001)]);
    expect(live.stoppedSince).toBeNull();
    expect(run(40, [point(0, 0.01), point(10, 0), point(25, 0.001)]).stoppedSince).toBe(iso(10));
    expect(run(15, [point(0), point(15, 0.003)]).stoppedSince).toBeNull();
  });

  it("ignores points before the tracking start beyond the clock tolerance, as if there were none", () => {
    expect(run(30, [point(-6, 1, 0)], { lat: 1, lng: 0 })).toEqual(run(30, [], { lat: 1, lng: 0 }));
    expect(run(30, [point(-4, 1, 0)], { lat: 1, lng: 0 }).lastSignalAt).toBe(iso(-4));
  });

  it("ignores a point further in the future than the clock tolerance", () => {
    const live = run(10, [point(5, 0), point(20, 1, 0)], { lat: 2, lng: 0 });
    expect(live.lastSignalAt).toBe(iso(5));
    expect(live).toEqual(run(10, [point(5, 0)], { lat: 2, lng: 0 }));
  });
});

describe("liveNumbers coverage (section 7)", () => {
  it("calculates coverage until now from the start and the points", () => {
    // 100 minutes moving with points only at the ends: 70 minutes missing, 30% covered.
    expect(run(100, [point(0), point(100, 1)]).coveragePercent).toBe(30);
    expect(run(100, []).coveragePercent).toBe(30);
    // A stop counts entirely.
    expect(run(100, [point(0), point(100, 0.001)]).coveragePercent).toBe(100);
  });
});
