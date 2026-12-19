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

/** Applied corrections are rounded to this step so a repeated point gets the same time. */
const CLOCK_APPLIED_STEP_MS = 10_000;

/** A manual clock fix is recognized when the wall/monotonic jump matches the offset closely. */
const CLOCK_JUMP_MIN_TOLERANCE_MS = 30_000;
const CLOCK_JUMP_TOLERANCE_RATIO = 0.1;

export type ClockOffsetStorage = {
  read(): string | null;
  write(value: string): void;
  remove(): void;
};

type ClockOffsetRecord = { offsetMs: number; measuredAtMs: number };

type ClockReference = { wallMs: number; monoMs: number };

export type ServerClock = {
  recordServerTime(serverMs: number, sentAtMs: number, receivedAtMs: number): void;
  clockOffsetMs(): number;
  correctedNow(): number;
  correctLocationTimes(timestampsMs: number[], phoneNowMs: number): number[];
  subscribe(listener: () => void): () => void;
};

function parseClockOffset(raw: string | null): ClockOffsetRecord | null {
  if (raw === null || raw === "") return null;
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

function appliedOffsetMs(offsetMs: number): number {
  if (Math.abs(offsetMs) < CLOCK_CORRECTION_MIN_MS) return 0;
  return Math.round(offsetMs / CLOCK_APPLIED_STEP_MS) * CLOCK_APPLIED_STEP_MS;
}

/**
 * Measures and applies `offset = server - (sent + received) / 2` (part 21). The last valid
 * measurement lives in memory and in the platform storage, with its measurement date, and expires
 * after 7 days so the app can open offline.
 */
export function createServerClock(
  storage: ClockOffsetStorage,
  now: () => number = () => Date.now(),
  monotonic: () => number = () => performance.now(),
): ServerClock {
  let offsetMs: number | null = null;
  let measuredAtMs: number | null = null;
  let reference: ClockReference | null = null;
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

  function setReference(): void {
    reference = { wallMs: now(), monoMs: monotonic() };
  }

  function notify(): void {
    for (const listener of [...listeners]) {
      listener();
    }
  }

  function clearOffset(): void {
    offsetMs = null;
    measuredAtMs = null;
    persisted = null;
    reference = null;
    removeQuietly();
    notify();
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
      if (raw !== null && raw !== "") removeQuietly();
      return;
    }
    offsetMs = record.offsetMs;
    measuredAtMs = record.measuredAtMs;
    persisted = record;
    setReference();
  }

  function currentOffset(): number {
    load();
    if (offsetMs === null || measuredAtMs === null) return 0;
    const wallNow = now();
    if (reference !== null) {
      const monoNow = monotonic();
      // Wall time moving faster (or slower) than monotonic time means the phone clock changed.
      const jump = wallNow - reference.wallMs - (monoNow - reference.monoMs);
      const tolerance = Math.max(
        CLOCK_JUMP_MIN_TOLERANCE_MS,
        CLOCK_JUMP_TOLERANCE_RATIO * Math.abs(offsetMs),
      );
      // A monotonic clock may pause while the phone sleeps, so only a jump that cancels the
      // measured difference (phone behind fixed forward, or ahead fixed backward) drops it.
      if (Math.abs(jump) >= CLOCK_CORRECTION_MIN_MS && Math.abs(jump - offsetMs) <= tolerance) {
        clearOffset();
        return 0;
      }
    }
    const age = wallNow - measuredAtMs;
    // A clock moved backwards leaves a future date: still expire past 7 days, not immediately.
    if (!Number.isFinite(age) || Math.abs(age) > CLOCK_OFFSET_MAX_AGE_MS) {
      clearOffset();
      return 0;
    }
    return offsetMs;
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
    setReference();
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
    return now() + appliedOffsetMs(currentOffset());
  }

  function correctLocationTimes(timestampsMs: number[], phoneNowMs: number): number[] {
    const offset = currentOffset();
    const applied = appliedOffsetMs(offset);
    if (applied === 0 || timestampsMs.length === 0 || !Number.isFinite(phoneNowMs)) {
      return [...timestampsMs];
    }
    let newestMs = -Infinity;
    for (const timestamp of timestampsMs) {
      if (Number.isFinite(timestamp) && timestamp > newestMs) newestMs = timestamp;
    }
    if (newestMs === -Infinity) return [...timestampsMs];
    // Classify the source of the whole batch by its newest point: a point stamped by the phone
    // clock is closer to the phone's now than to the corrected now. Old points in the same batch
    // follow the batch (GPS points can look like phone points when they are older than half the
    // offset). Thresholds use the raw offset, the applied correction the rounded one.
    const phoneClock = Math.abs(phoneNowMs - newestMs) <= Math.abs(phoneNowMs + offset - newestMs);
    if (!phoneClock) return [...timestampsMs];
    return timestampsMs.map((timestamp) =>
      Number.isFinite(timestamp) ? timestamp + applied : timestamp,
    );
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return { recordServerTime, clockOffsetMs, correctedNow, correctLocationTimes, subscribe };
}
