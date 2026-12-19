import type { LoginNext } from "./login-next";

/**
 * The destination of the login that just succeeded, kept in memory only between the login's
 * `signIn` and the signed-in area's first render after the guard switches (part 19). Tied to
 * the account that signed in, consumed once and cleared on failure, logout or unmount.
 */
let pending: { next: LoginNext; userId: string } | null = null;

export function setPendingLoginNext(next: LoginNext, userId: string): void {
  pending = { next, userId };
}

/** Returns the pending destination only for the account that signed in, and always clears it. */
export function consumePendingLoginNext(userId: string): LoginNext | null {
  const current = pending;
  pending = null;
  return current !== null && current.userId === userId ? current.next : null;
}

export function clearPendingLoginNext(): void {
  pending = null;
}
