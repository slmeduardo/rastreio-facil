import {
  CLOCK_OFFSET_KEY,
  CLOCK_OFFSET_MAX_AGE_MS,
  CLOCK_PERSIST_EVERY_MS,
  createServerClock,
} from "./server-clock-core";

jest.mock("expo-secure-store", () => {
  const globals = globalThis as { __phoneClockSecureStore?: Map<string, string> };
  let store = globals.__phoneClockSecureStore;
  if (store === undefined) {
    store = new Map<string, string>();
    globals.__phoneClockSecureStore = store;
  }
  const current = store;
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42,
    getItem: jest.fn((key: string) => current.get(key) ?? null),
    setItem: jest.fn((key: string, value: string) => {
      current.set(key, value);
    }),
  };
});

function secureStore(): Map<string, string> {
  const globals = globalThis as { __phoneClockSecureStore?: Map<string, string> };
  let store = globals.__phoneClockSecureStore;
  if (store === undefined) {
    store = new Map<string, string>();
    globals.__phoneClockSecureStore = store;
  }
  return store;
}

type Modules = {
  client: typeof import("./client");
  clock: typeof import("./server-clock");
};

/** Fresh module instances, like reopening the app over the same device storage. */
function freshModules(): Modules {
  let loaded: Modules | undefined;
  jest.isolateModules(() => {
    const clock = jest.requireActual<Modules["clock"]>("./server-clock");
    const client = jest.requireActual<Modules["client"]>("./client");
    loaded = { client, clock };
  });
  if (loaded === undefined) throw new Error("modules did not load");
  return loaded;
}

beforeEach(() => {
  secureStore().clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("AC-21.2 — the app measures and stores the server clock offset", () => {
  it("AC-21.2 measures x-server-time on responses, ignores a slow one, and keeps the offset across a reopen for 7 days", async () => {
    jest.useFakeTimers();
    const start = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(start);
    const { client, clock } = freshModules();
    const durations = [40, 12_000];
    const offsets = [600_000, 900_000];
    let call = 0;
    const fakeFetch: import("./client").FetchLike = (_url, _init) => {
      const sentAt = Date.now();
      const duration = durations[call] ?? 0;
      const offset = offsets[call] ?? 0;
      call += 1;
      jest.setSystemTime(sentAt + duration);
      const serverMs = sentAt + duration / 2 + offset;
      return Promise.resolve({
        status: 204,
        headers: {
          get: (name) => (name.toLowerCase() === "x-server-time" ? String(serverMs) : null),
        },
        text: () => Promise.resolve(""),
      });
    };
    const api = client.createApiClient({
      baseUrl: "http://localhost:3000",
      fetch: fakeFetch,
      getToken: () => null,
      onSessionExpired: () => {},
    });

    await api.request({ method: "GET", path: "/a", response: null, auth: false });
    await api.request({ method: "GET", path: "/b", response: null, auth: false });

    expect(clock.clockOffsetMs()).toBe(600_000);
    expect(JSON.parse(secureStore().get(CLOCK_OFFSET_KEY) ?? "")).toEqual({
      offsetMs: 600_000,
      measuredAtMs: start + 40,
    });

    // Reopened offline one day later: the stored value still applies.
    jest.setSystemTime(start + 86_400_000);
    const reopened = freshModules().clock;
    expect(reopened.clockOffsetMs()).toBe(600_000);

    // Valid through the seventh day, gone one millisecond after.
    jest.setSystemTime(start + 40 + CLOCK_OFFSET_MAX_AGE_MS);
    expect(reopened.clockOffsetMs()).toBe(600_000);
    jest.setSystemTime(start + 40 + CLOCK_OFFSET_MAX_AGE_MS + 1);
    expect(reopened.clockOffsetMs()).toBe(0);
    // Native removal overwrites synchronously with an empty value, which reads as no record.
    expect(secureStore().get(CLOCK_OFFSET_KEY)).toBe("");
    expect(freshModules().clock.clockOffsetMs()).toBe(0);
  });

  it("AC-21.2 ignores responses without a valid header and accepts a round trip of exactly 10 s", async () => {
    jest.useFakeTimers();
    const start = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(start);
    const { client, clock } = freshModules();
    const replies: { header: string | null; duration: number }[] = [
      { header: null, duration: 0 },
      { header: "not-a-number", duration: 0 },
      { header: "valid", duration: 10_000 },
    ];
    let call = 0;
    const fakeFetch: import("./client").FetchLike = () => {
      const reply = replies[call];
      call += 1;
      if (reply === undefined) return Promise.reject(new Error("unexpected call"));
      const sentAt = Date.now();
      jest.setSystemTime(sentAt + reply.duration);
      const serverMs = sentAt + reply.duration / 2 + 600_000;
      const value = reply.header === "valid" ? String(serverMs) : reply.header;
      return Promise.resolve({
        status: 204,
        headers: {
          get: (name) => (name.toLowerCase() === "x-server-time" ? value : null),
        },
        text: () => Promise.resolve(""),
      });
    };
    const api = client.createApiClient({
      baseUrl: "http://localhost:3000",
      fetch: fakeFetch,
      getToken: () => null,
      onSessionExpired: () => {},
    });

    await api.request({ method: "GET", path: "/a", response: null, auth: false });
    await api.request({ method: "GET", path: "/b", response: null, auth: false });
    await api.request({ method: "GET", path: "/c", response: null, auth: false });

    expect(clock.clockOffsetMs()).toBe(600_000);
  });
});

describe("AC-21.2 — a phone clock fixed by hand drops the stale offset", () => {
  const BASE_WALL_MS = 1_000_000_000_000;

  function controlledClock(initial: string | null = null) {
    let wallMs = BASE_WALL_MS;
    let monoMs = 5_000;
    let stored: string | null = initial;
    const clock = createServerClock(
      {
        read: () => stored,
        write: (value) => {
          stored = value;
        },
        remove: () => {
          stored = null;
        },
      },
      () => wallMs,
      () => monoMs,
    );
    return {
      clock,
      stored: () => stored,
      wall: () => wallMs,
      advanceReal(ms: number) {
        wallMs += ms;
        monoMs += ms;
      },
      moveWall(ms: number) {
        wallMs += ms;
      },
      record(offsetMs: number) {
        clock.recordServerTime(wallMs + offsetMs, wallMs, wallMs);
      },
    };
  }

  it("AC-21.2 drops a positive offset when a phone behind is fixed forward and notifies listeners", () => {
    const subject = controlledClock();
    const listener = jest.fn();
    subject.clock.subscribe(listener);
    subject.record(600_000);
    expect(subject.clock.clockOffsetMs()).toBe(600_000);
    listener.mockClear();

    // 10 s of real time, then the user moves the phone clock forward 10 minutes.
    subject.advanceReal(10_000);
    subject.moveWall(600_000);

    expect(subject.clock.clockOffsetMs()).toBe(0);
    expect(subject.stored()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(subject.clock.correctedNow()).toBe(subject.wall());
  });

  it("AC-21.2 drops a negative offset when a phone ahead is fixed backward past the measurement", () => {
    const subject = controlledClock();
    const listener = jest.fn();
    subject.clock.subscribe(listener);
    subject.record(-600_000);
    expect(subject.clock.clockOffsetMs()).toBe(-600_000);
    listener.mockClear();

    // The phone is 10 minutes ahead; fixing it puts it 590 s before the measurement date.
    subject.advanceReal(10_000);
    subject.moveWall(-600_000);
    expect(subject.wall() - BASE_WALL_MS).toBe(-590_000);

    expect(subject.clock.clockOffsetMs()).toBe(0);
    expect(subject.stored()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("AC-21.2 keeps the offset after a sleep-like jump that does not match it", () => {
    const subject = controlledClock();
    const listener = jest.fn();
    subject.clock.subscribe(listener);
    subject.record(600_000);
    listener.mockClear();

    // The phone slept 20 minutes: wall time moved, the monotonic clock paused.
    subject.moveWall(1_200_000);

    expect(subject.clock.clockOffsetMs()).toBe(600_000);
    expect(subject.stored()).not.toBeNull();
    expect(listener).not.toHaveBeenCalled();
  });

  it("AC-21.2 recognizes the fix from a stored record loaded on reopen", () => {
    const storedRecord = JSON.stringify({ offsetMs: 600_000, measuredAtMs: BASE_WALL_MS });
    const subject = controlledClock(storedRecord);
    expect(subject.clock.clockOffsetMs()).toBe(600_000);

    // The reference pair is taken when the stored record loads; a later fix still cancels it.
    subject.moveWall(600_000);
    expect(subject.clock.clockOffsetMs()).toBe(0);
    expect(subject.stored()).toBeNull();
  });
});

describe("AC-21.4 — points keep the GPS clock and correct only the phone clock", () => {
  it("AC-21.4 classifies a batch by its newest point and changes nothing under 1 minute", () => {
    jest.useFakeTimers();
    const phoneNow = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(phoneNow);
    const { clock } = freshModules();

    // Phone 10 minutes ahead: server - phone = -10 minutes.
    clock.recordServerTime(phoneNow - 600_000, phoneNow, phoneNow);
    expect(clock.clockOffsetMs()).toBe(-600_000);
    expect(clock.correctedNow()).toBe(phoneNow - 600_000);

    const freshPhonePoint = phoneNow - 1_000;
    const sixMinuteOldPhonePoint = phoneNow - 360_000;
    expect(clock.correctLocationTimes([freshPhonePoint, sixMinuteOldPhonePoint], phoneNow)).toEqual(
      [freshPhonePoint - 600_000, sixMinuteOldPhonePoint - 600_000],
    );

    const gpsFreshPoint = phoneNow - 600_000 + 8_000;
    const gpsOldPoint = phoneNow - 600_000 + 2_000;
    expect(clock.correctLocationTimes([gpsFreshPoint, gpsOldPoint], phoneNow)).toEqual([
      gpsFreshPoint,
      gpsOldPoint,
    ]);

    // Under 1 minute nothing changes.
    clock.recordServerTime(phoneNow + 30_000, phoneNow, phoneNow);
    expect(clock.clockOffsetMs()).toBe(30_000);
    expect(clock.correctedNow()).toBe(phoneNow);
    expect(clock.correctLocationTimes([phoneNow - 1_000], phoneNow)).toEqual([phoneNow - 1_000]);
  });

  it("AC-21.4 does not correct old GPS-time points when the phone is 20 minutes behind", () => {
    jest.useFakeTimers();
    const phoneNow = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(phoneNow);
    const { clock } = freshModules();

    // Phone 20 minutes behind: server - phone = +20 minutes.
    clock.recordServerTime(phoneNow + 1_200_000, phoneNow, phoneNow);
    expect(clock.clockOffsetMs()).toBe(1_200_000);
    const freshGpsPoint = phoneNow + 1_200_000;
    const twelveMinuteOldGpsPoint = freshGpsPoint - 12 * 60_000;
    expect(clock.correctLocationTimes([twelveMinuteOldGpsPoint, freshGpsPoint], phoneNow)).toEqual([
      twelveMinuteOldGpsPoint,
      freshGpsPoint,
    ]);
  });

  it("AC-21.4 corrects a phone-clock batch forward when the phone is behind", () => {
    jest.useFakeTimers();
    const phoneNow = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(phoneNow);
    const { clock } = freshModules();

    clock.recordServerTime(phoneNow + 1_200_000, phoneNow, phoneNow);
    const batch = [phoneNow - 1_000, phoneNow - 30_000];
    expect(clock.correctLocationTimes(batch, phoneNow)).toEqual([
      phoneNow + 1_199_000,
      phoneNow + 1_170_000,
    ]);
  });

  it("AC-21.4 applies the offset rounded to 10 s while keeping the raw offset and thresholds", () => {
    jest.useFakeTimers();
    const phoneNow = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(phoneNow);
    const { clock } = freshModules();

    clock.recordServerTime(phoneNow + 600_400, phoneNow, phoneNow);
    expect(clock.clockOffsetMs()).toBe(600_400);
    expect(clock.correctedNow()).toBe(phoneNow + 600_000);
    const point = phoneNow - 1_000;
    expect(clock.correctLocationTimes([point], phoneNow)).toEqual([point + 600_000]);

    clock.recordServerTime(phoneNow + 59_999, phoneNow, phoneNow);
    expect(clock.clockOffsetMs()).toBe(59_999);
    expect(clock.correctedNow()).toBe(phoneNow);
    expect(clock.correctLocationTimes([point], phoneNow)).toEqual([point]);
  });
});

describe("AC-21.2 — the stored offset is not rewritten on every response", () => {
  it("AC-21.2 writes again only when the offset moves 1 s or the stored one is an hour old", () => {
    let nowMs = 1_000_000_000_000;
    const writes: string[] = [];
    const clock = createServerClock(
      { read: () => null, write: (value) => writes.push(value), remove: () => {} },
      () => nowMs,
    );
    const measure = (offsetMs: number) => clock.recordServerTime(nowMs + offsetMs, nowMs, nowMs);

    measure(600_000);
    measure(600_400);
    expect(writes).toHaveLength(1);
    expect(clock.clockOffsetMs()).toBe(600_400);

    measure(601_500);
    expect(writes).toHaveLength(2);

    nowMs += CLOCK_PERSIST_EVERY_MS;
    measure(601_500);
    expect(writes).toHaveLength(3);
  });
});
