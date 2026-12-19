/** A clock difference smaller than this changes nothing: the API's 5-minute tolerance covers it. */
export const CLOCK_CORRECTION_MIN_MS = 60_000;

/** Difference at which the driver is warned to turn on automatic date and time. */
export const CLOCK_WARNING_MIN_MS = 120_000;

/** Device storage key (not account data: a clock offset belongs to the device). */
export const CLOCK_OFFSET_KEY = "rastreio.clock-offset";

/** How long a stored measurement is used when the app opens offline. */
export const CLOCK_OFFSET_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Responses slower than this are too imprecise to measure the offset and are ignored. */
export const CLOCK_MAX_ROUND_TRIP_MS = 10_000;

/**
 * The stored measurement is rewritten only when the offset moved this much or the stored one is
 * this old: every API response measures, and a keychain write per response is wasted work.
 */
export const CLOCK_PERSIST_MIN_CHANGE_MS = 1_000;
export const CLOCK_PERSIST_EVERY_MS = 60 * 60 * 1000;

export type ClockOffsetStorage = {
  read(): string | null;
  write(value: string): void;
  remove(): void;
};

type ClockOffsetRecord = { offsetMs: number; measuredAtMs: number };

export type ServerClock = {
  recordServerTime(serverMs: number, sentAtMs: number, receivedAtMs: number): void;
  clockOffsetMs(): number;
  correctedNow(): number;
  correctLocationTime(timestampMs: number, phoneNowMs: number): number;
  subscribe(listener: () => void): () => void;
};

function parseClockOffset(raw: string | null): ClockOffsetRecord | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { offsetMs, measuredAtMs } = value as { offsetMs?: unknown; measuredAtMs?: unknown };
  if (typeof offsetMs !== "number" || !Number.isFinite(offsetMs)) return null;
  if (typeof measuredAtMs !== "number" || !Number.isFinite(measuredAtMs)) return null;
  return { offsetMs, measuredAtMs };
}

/**
 * Measures and applies `offset = server - (sent + received) / 2` (part 21). The last valid
 * measurement lives in memory and in the platform storage, with its measurement date, and expires
 * after 7 days so the app can open offline.
 */
export function createServerClock(
  storage: ClockOffsetStorage,
  now: () => number = () => Date.now(),
): ServerClock {
  let offsetMs: number | null = null;
  let measuredAtMs: number | null = null;
  let loaded = false;
  let persisted: ClockOffsetRecord | null = null;
  const listeners = new Set<() => void>();

  function removeQuietly(): void {
    try {
      storage.remove();
    } catch {
      // A storage failure only leaves the stale record for the next open to ignore.
    }
  }

  function load(): void {
    if (loaded) return;
    loaded = true;
    let raw: string | null = null;
    try {
      raw = storage.read();
    } catch {
      raw = null;
    }
    const record = parseClockOffset(raw);
    if (record === null) {
      if (raw !== null) removeQuietly();
      return;
    }
    offsetMs = record.offsetMs;
    measuredAtMs = record.measuredAtMs;
    persisted = record;
  }

  function currentOffset(): number {
    load();
    if (offsetMs === null || measuredAtMs === null) return 0;
    const age = now() - measuredAtMs;
    // A clock moved backwards leaves a future date: still expire past 7 days, not immediately.
    if (!Number.isFinite(age) || Math.abs(age) > CLOCK_OFFSET_MAX_AGE_MS) {
      offsetMs = null;
      measuredAtMs = null;
      removeQuietly();
      return 0;
    }
    return offsetMs;
  }

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function recordServerTime(serverMs: number, sentAtMs: number, receivedAtMs: number): void {
    if (
      !Number.isFinite(serverMs) ||
      !Number.isFinite(sentAtMs) ||
      !Number.isFinite(receivedAtMs)
    ) {
      return;
    }
    const roundTripMs = receivedAtMs - sentAtMs;
    if (roundTripMs < 0 || roundTripMs > CLOCK_MAX_ROUND_TRIP_MS) return;
    const measured = serverMs - (sentAtMs + receivedAtMs) / 2;
    if (!Number.isFinite(measured)) return;
    load();
    offsetMs = measured;
    measuredAtMs = receivedAtMs;
    if (
      persisted === null ||
      Math.abs(measured - persisted.offsetMs) >= CLOCK_PERSIST_MIN_CHANGE_MS ||
      Math.abs(receivedAtMs - persisted.measuredAtMs) >= CLOCK_PERSIST_EVERY_MS
    ) {
      try {
        storage.write(JSON.stringify({ offsetMs: measured, measuredAtMs: receivedAtMs }));
        persisted = { offsetMs: measured, measuredAtMs: receivedAtMs };
      } catch {
        // The measurement still works in memory until the next response or open.
      }
    }
    notify();
  }

  function clockOffsetMs(): number {
    return currentOffset();
  }

  function correctedNow(): number {
    const offset = currentOffset();
    const applied = Math.abs(offset) >= CLOCK_CORRECTION_MIN_MS ? offset : 0;
    return now() + applied;
  }

  function correctLocationTime(timestampMs: number, phoneNowMs: number): number {
    if (!Number.isFinite(timestampMs) || !Number.isFinite(phoneNowMs)) return timestampMs;
    const offset = currentOffset();
    if (Math.abs(offset) < CLOCK_CORRECTION_MIN_MS) return timestampMs;
    const correctedNowMs = phoneNowMs + offset;
    // A point stamped by the phone clock is closer to the phone's now than to the corrected now.
    return Math.abs(phoneNowMs - timestampMs) <= Math.abs(correctedNowMs - timestampMs)
      ? timestampMs + offset
      : timestampMs;
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return { recordServerTime, clockOffsetMs, correctedNow, correctLocationTime, subscribe };
}
