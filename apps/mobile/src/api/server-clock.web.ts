import { CLOCK_OFFSET_KEY, createServerClock, type ServerClock } from "./server-clock-core";

export {
  CLOCK_CORRECTION_MIN_MS,
  CLOCK_OFFSET_KEY,
  CLOCK_WARNING_MIN_MS,
} from "./server-clock-core";

// A clock offset is a device fact, not account data: it survives logout and deletion until the
// browser storage is cleared. The web app reads it but never tracks locations or receipts.
const clock: ServerClock = createServerClock(
  {
    read() {
      try {
        return localStorage.getItem(CLOCK_OFFSET_KEY);
      } catch {
        // Private mode or blocked storage: start without a measurement.
        return null;
      }
    },
    write(value) {
      try {
        localStorage.setItem(CLOCK_OFFSET_KEY, value);
      } catch {
        // Still works in memory for this tab; the next response tries again.
      }
    },
    remove() {
      try {
        localStorage.removeItem(CLOCK_OFFSET_KEY);
      } catch {
        // Nothing else to do; the next read ignores the stale value.
      }
    },
  },
  () => Date.now(),
  () => performance.now(),
);

export function recordServerTime(serverMs: number, sentAtMs: number, receivedAtMs: number): void {
  clock.recordServerTime(serverMs, sentAtMs, receivedAtMs);
}

export function clockOffsetMs(): number {
  return clock.clockOffsetMs();
}

export function correctedNow(): number {
  return clock.correctedNow();
}

export function correctLocationTimes(timestampsMs: number[], phoneNowMs: number): number[] {
  return clock.correctLocationTimes(timestampsMs, phoneNowMs);
}

/** Lets the tracking panel update its warning as soon as a response changes the offset. */
export function subscribeServerClock(listener: () => void): () => void {
  return clock.subscribe(listener);
}
