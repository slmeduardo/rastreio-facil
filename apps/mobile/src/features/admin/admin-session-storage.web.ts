import {
  ADMIN_SESSION_KEY,
  type AdminSession,
  parseAdminSession,
  serializeAdminSession,
} from "./admin-session-format";

// The support panel never persists past the tab: sessionStorage closes with the tab, and the
// panel token is kept out of localStorage (rules 3 and 12).

export function readAdminSession(): AdminSession | null {
  try {
    const raw = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
    const session = parseAdminSession(raw);
    if (raw !== null && session === null) {
      window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
    }
    return session;
  } catch {
    return null;
  }
}

export function writeAdminSession(session: AdminSession): void {
  const raw = serializeAdminSession(session);
  try {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, raw);
  } catch {
    // Private mode or blocked storage: the tab keeps the session only in memory.
  }
}

/** Without `expectedToken`, always clears; with it, only when that token is still stored. */
export function clearAdminSession(expectedToken?: string): void {
  try {
    if (expectedToken !== undefined) {
      const current = parseAdminSession(window.sessionStorage.getItem(ADMIN_SESSION_KEY));
      if (current?.token !== expectedToken) {
        return;
      }
    }
    window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // Nothing to clear.
  }
}
