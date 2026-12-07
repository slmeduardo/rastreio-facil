import {
  type AccountOwnerStorage,
  type SessionStorage,
  type StoredSession,
  serializeSession,
} from "@/features/auth/session-format";
import type { TabSync } from "@/features/auth/tab-sync";

// In-memory fakes of the session ports, shared by the store tests and the screen tests.

/** The session port plus the switches a test flips to script failures and slow calls. */
export type MemorySessionStorage = SessionStorage & {
  /** `read` rejects (a held read checks it at `open()`). */
  failRead: boolean;
  /** `write` rejects and changes nothing. */
  failWrite: boolean;
  /** How many of the next `clear` calls reject. */
  failClear: number;
  /** A write takes effect at once (like the native call order) but resolves at `openGates()`. */
  hold: boolean;
};

export type MemorySession = {
  storage: MemorySessionStorage;
  current(): StoredSession | null;
  /** Resolves every held write. */
  openGates(): void;
  /**
   * Holds only the next `read`: it snapshots the stored value when it starts and answers with that
   * snapshot at `open()`, like a slow keystore read that a local transition overtakes.
   */
  holdNextRead(): { open(): void };
  readsInFlight(): number;
  maxReadsInFlight(): number;
};

type NotifyOption = { notify?: boolean };

/**
 * Another tab of the same browser: it changes the stored session without this tab's `storage`
 * (no `hold`, no `failWrite`, no spy of the test) and tells this tab, as the browser does only in
 * the other tabs. A change to the same value tells nobody, like the browser.
 */
export type OtherTab = {
  /** `notify: false` keeps the notice pending until `notify()`. */
  write(session: StoredSession, options?: NotifyOption): void;
  clear(options?: NotifyOption): void;
  /** Tells this tab once: a pending notice, or a `pageshow` from the bfcache with nothing changed. */
  notify(): void;
};

export type MemorySessionWithTabs = MemorySession & {
  tabSync: TabSync;
  listenerCount(): number;
  otherTab: OtherTab;
};

export function memorySession(initial?: StoredSession | null): MemorySession;
export function memorySession(
  initial: StoredSession | null,
  options: { tabs: true },
): MemorySessionWithTabs;
export function memorySession(
  initial: StoredSession | null = null,
  _options: { tabs?: boolean } = {},
): MemorySessionWithTabs {
  let session = initial;
  const writeGates: (() => void)[] = [];
  let nextReadGate: Promise<void> | null = null;
  let readsInFlight = 0;
  let maxReadsInFlight = 0;
  const storage: MemorySessionStorage = {
    failRead: false,
    failWrite: false,
    failClear: 0,
    hold: false,
    read: async () => {
      readsInFlight += 1;
      maxReadsInFlight = Math.max(maxReadsInFlight, readsInFlight);
      try {
        const gate = nextReadGate;
        nextReadGate = null;
        const snapshot = session;
        if (gate !== null) {
          await gate;
        }
        if (storage.failRead) {
          throw new Error("keystore");
        }
        return gate === null ? session : snapshot;
      } finally {
        readsInFlight -= 1;
      }
    },
    write: async (next) => {
      if (storage.failWrite) {
        throw new Error("disk full");
      }
      session = next;
      if (storage.hold) {
        await new Promise<void>((resolve) => writeGates.push(resolve));
      }
    },
    clear: async () => {
      if (storage.failClear > 0) {
        storage.failClear -= 1;
        throw new Error("locked");
      }
      session = null;
    },
  };

  const listeners = new Set<() => void>();
  const tabSync: TabSync = {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  const tellThisTab = () => {
    for (const listener of [...listeners]) {
      listener();
    }
  };
  const changedByOtherTab = (next: StoredSession | null, options: NotifyOption) => {
    const before = session === null ? null : serializeSession(session);
    const after = next === null ? null : serializeSession(next);
    session = next;
    if (before !== after && options.notify !== false) {
      tellThisTab();
    }
  };

  return {
    storage,
    current: () => session,
    openGates: () => {
      for (const open of writeGates.splice(0)) {
        open();
      }
    },
    holdNextRead: () => {
      let release: () => void = () => {};
      nextReadGate = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { open: () => release() };
    },
    readsInFlight: () => readsInFlight,
    maxReadsInFlight: () => maxReadsInFlight,
    tabSync,
    listenerCount: () => listeners.size,
    otherTab: {
      write: (next, options = {}) => changedByOtherTab(next, options),
      clear: (options = {}) => changedByOtherTab(null, options),
      notify: tellThisTab,
    },
  };
}

export function memoryOwner(initial: string | null = null) {
  let owner = initial;
  const storage: AccountOwnerStorage = {
    read: async () => owner,
    write: async (id) => {
      owner = id;
    },
    clear: async () => {
      owner = null;
    },
  };
  return { storage, current: () => owner };
}
