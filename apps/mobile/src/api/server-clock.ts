import * as SecureStore from "expo-secure-store";
import { CLOCK_OFFSET_KEY, createServerClock, type ServerClock } from "./server-clock-core";

export {
  CLOCK_CORRECTION_MIN_MS,
  CLOCK_OFFSET_KEY,
  CLOCK_WARNING_MIN_MS,
} from "./server-clock-core";

// Readable with the screen locked (background uploads); never restored on another device from a
// backup. A clock offset is a device fact, not account data: it survives logout and deletion.
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const clock: ServerClock = createServerClock(
  {
    read() {
      try {
        return SecureStore.getItem(CLOCK_OFFSET_KEY, OPTIONS);
      } catch {
        // Invalidated Keystore or backup: start without a measurement, the next response measures.
        return null;
      }
    },
    write(value) {
      try {
        SecureStore.setItem(CLOCK_OFFSET_KEY, value, OPTIONS);
      } catch {
        // Still works in memory for this session; the next response tries again.
      }
    },
    remove() {
      try {
        // Overwrite synchronously so it cannot race a later write; an empty value is no record.
        SecureStore.setItem(CLOCK_OFFSET_KEY, "", OPTIONS);
      } catch {
        // Nothing else to do; the stale value is already ignored in memory.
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
