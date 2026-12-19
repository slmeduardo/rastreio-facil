import { CLOCK_OFFSET_KEY, CLOCK_OFFSET_MAX_AGE_MS } from "./server-clock-core";

type ClockModule = typeof import("./server-clock");

function freshClock(): ClockModule {
  let loaded: ClockModule | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<ClockModule>("./server-clock");
  });
  if (loaded === undefined) throw new Error("server-clock did not load");
  return loaded;
}

beforeEach(() => {
  window.localStorage.clear();
  jest.useRealTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("server clock on the web (AC-21.2)", () => {
  it("AC-21.2 persists the measured offset in localStorage across a reopen and expires after 7 days", () => {
    jest.useFakeTimers();
    const start = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(start);
    const first = freshClock();

    first.recordServerTime(start + 600_000, start, start);
    expect(first.clockOffsetMs()).toBe(600_000);
    expect(JSON.parse(window.localStorage.getItem(CLOCK_OFFSET_KEY) ?? "")).toEqual({
      offsetMs: 600_000,
      measuredAtMs: start,
    });

    const reopened = freshClock();
    expect(reopened.clockOffsetMs()).toBe(600_000);

    jest.setSystemTime(start + CLOCK_OFFSET_MAX_AGE_MS);
    expect(reopened.clockOffsetMs()).toBe(600_000);
    jest.setSystemTime(start + CLOCK_OFFSET_MAX_AGE_MS + 1);
    expect(reopened.clockOffsetMs()).toBe(0);
    expect(window.localStorage.getItem(CLOCK_OFFSET_KEY)).toBeNull();
  });
});
