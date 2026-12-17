import type {
  AccountOwnerStorage,
  SessionStorage,
  StoredSession,
} from "@/features/auth/session-format";

// In-memory fakes of the session ports, shared by the store tests and the screen tests.

/** The session port plus the switches a test flips to script failures and slow calls. */
export type MemorySessionStorage = SessionStorage & {
  /** `read` rejects. */
  failRead: boolean;
  /** `write` rejects and changes nothing. */
  failWrite: boolean;
  /** How many of the next `clear` calls reject. */
  failClear: number;
  /** A write takes effect at once (like the native call order) but resolves at `openGates()`. */
  hold: boolean;
  /** A read waits for `openReads()`, then answers with the value of that moment. */
  holdRead: boolean;
};

export function memorySession(initial: StoredSession | null = null) {
  let session = initial;
  const writeGates: (() => void)[] = [];
  const readGates: (() => void)[] = [];
  let readsInFlight = 0;
  let maxReadsInFlight = 0;
  const storage: MemorySessionStorage = {
    failRead: false,
    failWrite: false,
    failClear: 0,
    hold: false,
    holdRead: false,
    read: async () => {
      readsInFlight += 1;
      maxReadsInFlight = Math.max(maxReadsInFlight, readsInFlight);
      try {
        if (storage.holdRead) {
          await new Promise<void>((resolve) => readGates.push(resolve));
        }
        if (storage.failRead) {
          throw new Error("keystore");
        }
        return session;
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
  return {
    storage,
    current: () => session,
    /** Resolves every held write. */
    openGates: () => {
      for (const open of writeGates.splice(0)) {
        open();
      }
    },
    /** Lets every held read answer. */
    openReads: () => {
      for (const open of readGates.splice(0)) {
        open();
      }
    },
    readsInFlight: () => readsInFlight,
    maxReadsInFlight: () => maxReadsInFlight,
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
