import { describe, expect, it } from "vitest";
import { type CoverageInput, coveragePercent } from "./coverage.js";

const MIN = 60_000;
/** About 1.1 km per 0.01 of latitude. */
const at = (minutes: number, lat = 0) => ({ at: minutes * MIN, lat, lng: 0 });
const run = (
  endMinutes: number,
  points: CoverageInput["points"],
  extra: Partial<CoverageInput> = {},
) =>
  coveragePercent({
    startedAt: 0,
    endedAt: endMinutes * MIN,
    points,
    endPosition: points.at(-1) ?? null,
    ...extra,
  });

describe("coveragePercent (section 7)", () => {
  it("counts a stop of any length as covered", () => {
    expect(run(2000, [at(0), at(2000, 0.001)])).toBe(100);
  });

  it("counts only the excess over 30 minutes of a gap in motion", () => {
    // 100 minutes moving without a point: 70 are missing.
    expect(run(100, [at(0), at(100, 1)])).toBe(30);
    expect(run(100, [at(0), at(30, 1), at(60, 2), at(90, 3), at(100, 4)])).toBe(100);
  });

  it("needs exactly 70% on the boundary and rounds down", () => {
    expect(run(200, [at(0), at(90, 1), at(110, 1), at(140, 2), at(170, 3), at(200, 4)])).toBe(70);
    expect(run(200, [at(0), at(91, 1), at(110, 1), at(140, 2), at(170, 3), at(200, 4)])).toBe(69);
  });

  it("detects a phone left behind by the receipt position", () => {
    const left = [at(0), at(10)];
    expect(run(310, left, { endPosition: { lat: 3, lng: 0 } })).toBeLessThan(70);
    expect(run(310, left, { endPosition: { lat: 0, lng: 0 } })).toBe(100);
  });

  it("treats the start without points as motion, and gives 30 minutes with no point at all", () => {
    expect(run(100, [at(80), at(100)])).toBe(50);
    expect(run(100, [])).toBe(30);
    // A load of less than 30 minutes is never penalized (section 6.4, short tracking).
    expect(run(9, [])).toBe(100);
    expect(run(0, [])).toBe(100);
  });

  it("ignores order and points outside the period, and discounts server outages", () => {
    expect(run(100, [at(100, 1), at(500, 9), at(0), at(-5, 5)], { endPosition: null })).toBe(30);
    const outages = [{ from: 50 * MIN, to: 90 * MIN }];
    expect(run(100, [at(0), at(100, 1)], { outages })).toBe(70);
  });
});
