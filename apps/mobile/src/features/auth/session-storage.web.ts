import {
  ACCOUNT_OWNER_KEY,
  type AccountOwnerStorage,
  assertAccountOwner,
  parseAccountOwner,
  parseStoredSession,
  SESSION_KEY,
  type SessionStorage,
  serializeSession,
} from "./session-format";

export type { AccountOwnerStorage, SessionStorage, StoredSession } from "./session-format";

/** The part of `Storage` used here; tests pass a fake. */
export type WebStorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

async function readValid<T>(
  getStorage: () => WebStorageLike,
  key: string,
  parse: (raw: string) => T | null,
): Promise<T | null> {
  try {
    const raw = getStorage().getItem(key);
    if (raw === null) {
      return null;
    }
    const value = parse(raw);
    if (value === null) {
      getStorage().removeItem(key);
    }
    return value;
  } catch {
    // Private mode, quota, blocked storage: same as the native read that throws.
    try {
      getStorage().removeItem(key);
    } catch {
      // The next read tries again.
    }
    return null;
  }
}

export function createWebSessionStorage(getStorage: () => WebStorageLike): {
  session: SessionStorage;
  owner: AccountOwnerStorage;
} {
  return {
    session: {
      read: () => readValid(getStorage, SESSION_KEY, parseStoredSession),
      async write(session) {
        getStorage().setItem(SESSION_KEY, serializeSession(session));
      },
      async clear() {
        getStorage().removeItem(SESSION_KEY);
      },
    },
    owner: {
      read: () => readValid(getStorage, ACCOUNT_OWNER_KEY, parseAccountOwner),
      async write(userId) {
        getStorage().setItem(ACCOUNT_OWNER_KEY, assertAccountOwner(userId));
      },
      async clear() {
        getStorage().removeItem(ACCOUNT_OWNER_KEY);
      },
    },
  };
}

// Persistent on purpose: the shipper comes back the next day still signed in (plan 0003). Risk of
// XSS accepted there; no third-party script and no server HTML in the app (plan 0009).
const web = createWebSessionStorage(() => localStorage);

export const deviceSession = web.session;
export const accountOwner = web.owner;
