import * as SecureStore from "expo-secure-store";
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

// Readable with the screen locked (background upload of plan 0015); never restored on another
// device from a backup.
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/** Reads a key; anything unreadable or invalid is deleted and read as `null`. */
async function readValid<T>(key: string, parse: (raw: string) => T | null): Promise<T | null> {
  let raw: string | null;
  try {
    raw = await SecureStore.getItemAsync(key, OPTIONS);
  } catch {
    // Invalidated Keystore, restored backup: start signed out instead of hanging.
    await deleteQuietly(key);
    return null;
  }
  if (raw === null) {
    return null;
  }
  const value = parse(raw);
  if (value === null) {
    await deleteQuietly(key);
  }
  return value;
}

async function deleteQuietly(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key, OPTIONS);
  } catch {
    // Nothing else to do; the next read tries again.
  }
}

export const deviceSession: SessionStorage = {
  read: () => readValid(SESSION_KEY, parseStoredSession),
  async write(session) {
    await SecureStore.setItemAsync(SESSION_KEY, serializeSession(session), OPTIONS);
  },
  clear: () => SecureStore.deleteItemAsync(SESSION_KEY, OPTIONS),
};

export const accountOwner: AccountOwnerStorage = {
  read: () => readValid(ACCOUNT_OWNER_KEY, parseAccountOwner),
  async write(userId) {
    await SecureStore.setItemAsync(ACCOUNT_OWNER_KEY, assertAccountOwner(userId), OPTIONS);
  },
  clear: () => SecureStore.deleteItemAsync(ACCOUNT_OWNER_KEY, OPTIONS),
};
