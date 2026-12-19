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
    deleteItemAsync: jest.fn(async (key: string) => {
      current.delete(key);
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
    expect(secureStore().has(CLOCK_OFFSET_KEY)).toBe(false);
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

describe("AC-21.4 — points keep the GPS clock and correct only the phone clock", () => {
  it("AC-21.4 corrects only points stamped by the phone clock and changes nothing under 1 minute", () => {
    jest.useFakeTimers();
    const phoneNow = new Date(2026, 11, 19, 12, 0, 0).getTime();
    jest.setSystemTime(phoneNow);
    const { clock } = freshModules();

    // Phone 10 minutes ahead: server - phone = -10 minutes.
    clock.recordServerTime(phoneNow - 600_000, phoneNow, phoneNow);
    expect(clock.clockOffsetMs()).toBe(-600_000);
    expect(clock.correctedNow()).toBe(phoneNow - 600_000);

    const phonePoint = phoneNow + 5_000;
    const gpsPoint = phoneNow - 600_000 + 8_000;
    expect(clock.correctLocationTime(phonePoint, phoneNow)).toBe(phoneNow - 600_000 + 5_000);
    expect(clock.correctLocationTime(gpsPoint, phoneNow)).toBe(gpsPoint);

    // Under 1 minute nothing changes.
    clock.recordServerTime(phoneNow + 30_000, phoneNow, phoneNow);
    expect(clock.clockOffsetMs()).toBe(30_000);
    expect(clock.correctedNow()).toBe(phoneNow);
    expect(clock.correctLocationTime(phoneNow + 5_000, phoneNow)).toBe(phoneNow + 5_000);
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
