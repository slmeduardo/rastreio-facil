import type { AuthResponse, AuthUser } from "@rastreio/shared";
import { fetch as expoFetch } from "expo/fetch";
import * as authApi from "@/api/auth-api";
import { type ApiClient, createApiClient, type FetchLike } from "@/api/client";
import { API_BASE_URL } from "@/config/api-url";
import { type InstallMarker, installMarker } from "./install-marker";
import {
  type CleanupScope,
  clearLocalUserData,
  LOCAL_DATA_CLEANERS,
  type LocalDataCleaner,
} from "./local-data";
import {
  type AccountOwnerStorage,
  accountOwner,
  deviceSession,
  type SessionStorage,
  type StoredSession,
} from "./session-storage";

/** Why the session ended, shown by the login screen. Plan 0015 adds "account_deleted". */
export type SessionEndNotice = "session_expired";

/** Also shown by the login: the logout could not delete the device session (plan 0010). */
export type SignedOutNotice = SessionEndNotice | "logout_incomplete";

export type AuthState =
  | { status: "loading" }
  | { status: "signedOut"; notice: SignedOutNotice | null }
  | { status: "signedIn"; user: AuthUser };

export type SignInResult = { ok: true } | { ok: false };
/** `failed: ["session"]`: the device session could not be deleted (the screen tells the user). */
export type LogoutResult = { ok: true } | { ok: false; failed: string[] };

/**
 * The account an action started in. Contract: a screen action that goes on after an `await` and
 * sends authenticated requests takes `accountScope()` once at the start (`null`: does nothing),
 * sends every request with `auth: { token: scope.token }` and `signal: scope.signal`, and checks
 * `scope.signal.aborted` before each step that is not a request (navigate, write local state).
 * After a token change the next step never goes out, and one already sent carries the old token.
 */
export type AccountScope = { token: string; signal: AbortSignal };

export type SessionStore = {
  getState(): AuthState;
  subscribe(listener: () => void): () => void;
  hydrate(): Promise<void>;
  signIn(response: AuthResponse): Promise<SignInResult>;
  logout(): Promise<LogoutResult>;
  endSession(notice: SessionEndNotice): Promise<void>;
  refreshUser(): Promise<void>;
  getToken(): string | null;
  /** The current account, for an action that must not outlive it; `null` when signed out. */
  accountScope(): AccountScope | null;
  /** The single API client: same token and same "session expired" path for screens and tasks. */
  api: ApiClient;
};

export type SessionStoreOptions = {
  storage: SessionStorage;
  accountOwner: AccountOwnerStorage;
  cleaners: readonly LocalDataCleaner[];
  fetch: FetchLike;
  baseUrl: string;
  installMarker: InstallMarker;
};

/** A `401` keeps the account data (resumed by the same account); plan 0015 maps its notice. */
const END_SESSION_SCOPE: Record<SessionEndNotice, CleanupScope> = {
  session_expired: "credential",
};

/**
 * Owner of the session outside React: the background tasks of plan 0018 run without the tree and
 * need the same token, client and "session expired" path. React only observes it (auth-context).
 *
 * The state may go from signedIn (A) straight to signedIn (B), without signedOut in between (a
 * sign-in over another account's session). AccountStack then starts the signed-in area over:
 * its components (mounted again) and its navigation (back to "/"). Any in-memory cache per account
 * (from plan 0016 on) must also be reset when `user.id` changes, not only on signedOut.
 */
export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const { storage, cleaners } = options;
  let state: AuthState = { status: "loading" };
  // Assigned only by replaceToken.
  let currentToken: string | null = null;
  // Bumped by every token change (replaceToken): a /auth/me answer of an older generation is
  // dropped, so a late answer of account A never overwrites the session of account B.
  let generation = 0;
  // Aborted and replaced by every token change (replaceToken): ends the actions of the account.
  let scope = new AbortController();
  let hydration: Promise<void> | null = null;
  // A sign-in waits for a cleanup still running, so it never wipes the session it just wrote.
  let pendingCleanup: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  function setState(next: AuthState): void {
    state = next;
    for (const listener of listeners) {
      listener();
    }
  }

  /**
   * Every token change: a newer generation (drops late /auth/me answers) and a new account scope
   * (aborts the actions of the previous one). Always, even to the same value: bumping more only
   * drops older answers.
   */
  function replaceToken(token: string | null): void {
    currentToken = token;
    generation += 1;
    scope.abort();
    scope = new AbortController();
  }

  /** Signed in with `token` as `user`. */
  function enter(token: string, user: AuthUser): void {
    replaceToken(token);
    setState({ status: "signedIn", user });
  }

  /** Signed out in memory; the caller clears the device when it has to. */
  function leave(notice: SignedOutNotice | null): void {
    replaceToken(null);
    setState({ status: "signedOut", notice });
  }

  const api = createApiClient({
    baseUrl: options.baseUrl,
    fetch: options.fetch,
    getToken: () => currentToken,
    onSessionExpired: (sentToken) => {
      // A 401 of a request sent with a previous token never ends the current session.
      if (sentToken === currentToken) {
        void endSession("session_expired");
      }
    },
  });

  async function readSessionQuietly(): Promise<StoredSession | null> {
    try {
      return await storage.read();
    } catch {
      return null;
    }
  }

  async function hydrateOnce(): Promise<void> {
    await options.installMarker.clearIfReinstalled(async () => {
      await storage.clear();
      await options.accountOwner.clear();
    });
    const session = await readSessionQuietly();
    if (session === null) {
      setState({ status: "signedOut", notice: null });
      return;
    }
    // Signed in right away with the stored user: opens offline (rule 10).
    enter(session.token, session.user);
    void refreshUser();
  }

  function hydrate(): Promise<void> {
    hydration ??= hydrateOnce().catch(() => {
      // Never stay in "loading".
      leave(null);
    });
    return hydration;
  }

  async function refreshUser(): Promise<void> {
    const token = currentToken;
    const startedAt = generation;
    if (token === null) {
      return;
    }
    const result = await authApi.me(api);
    // Network, 5xx or an unexpected body: stay signed in (offline). A 401 already went through
    // onSessionExpired. A sign-in, logout or session end that started meanwhile wins.
    if (!result.ok || generation !== startedAt || currentToken !== token) {
      return;
    }
    // State first, then the write, both in this same tick: a sign-in starting later writes after it.
    setState({ status: "signedIn", user: result.data.user });
    try {
      await storage.write({ token, user: result.data.user });
    } catch {
      // The stored user stays older; the next launch refreshes it again.
    }
  }

  /**
   * The `user.id`s whose data may still be on the device. The platform storages never reject (an
   * unreadable item is deleted and read as absent, so it counts as "no owner"); a storage that does
   * reject counts as unknown, which clears.
   */
  async function previousOwners(): Promise<{ ids: Set<string>; unknown: boolean }> {
    const ids = new Set<string>();
    let unknown = false;
    if (state.status === "signedIn") {
      ids.add(state.user.id);
    }
    try {
      const stored = await storage.read();
      if (stored !== null) {
        ids.add(stored.user.id);
      }
      const owner = await options.accountOwner.read();
      if (owner !== null) {
        ids.add(owner);
      }
    } catch {
      unknown = true;
    }
    return { ids, unknown };
  }

  async function signIn(response: AuthResponse): Promise<SignInResult> {
    // The previous token stops being current right away: a late 401 or 200 of a request it sent
    // neither ends nor overwrites the session being written. The state stays the previous one
    // until the write.
    replaceToken(null);
    await pendingCleanup;
    const userId = response.user.id;
    const previous = await previousOwners();
    // Another account's data (queue, photos) is never seen or sent by this one. The same account
    // keeps it, so a driver signing in again after a 401 resumes the queue (rule 10).
    const switching = previous.unknown || [...previous.ids].some((id) => id !== userId);
    if (switching) {
      const { failed } = await clearLocalUserData({ scope: "account", cleaners });
      if (failed.length > 0) {
        // Never mark the leftovers of the previous account as this account's.
        return failSignIn("credential");
      }
    }
    try {
      // Owner first, then the session; if either fails nobody is signed in (see failSignIn).
      await options.accountOwner.write(userId);
      await storage.write(response);
    } catch {
      return failSignIn(switching ? "account" : "credential");
    }
    enter(response.token, response.user);
    return { ok: true };
  }

  /**
   * Signed out in memory and on the device, never signed in only in memory (to be signed out again
   * on the next launch) nor left in the previous account. After an account switch the owner may
   * already name the new account: the "account" scope removes it.
   */
  async function failSignIn(cleanupScope: CleanupScope): Promise<SignInResult> {
    leave(null);
    const cleanup = clearLocalUserData({ scope: cleanupScope, cleaners });
    pendingCleanup = cleanup;
    await cleanup;
    return { ok: false };
  }

  async function endSession(notice: SessionEndNotice): Promise<void> {
    if (state.status !== "signedIn") {
      return; // Idempotent: several 401 at once clear once.
    }
    leave(notice);
    const cleanup = clearLocalUserData({ scope: END_SESSION_SCOPE[notice], cleaners });
    pendingCleanup = cleanup;
    await cleanup;
  }

  async function logout(): Promise<LogoutResult> {
    await pendingCleanup;
    const token = currentToken;
    // signedOut only at the end: its notice depends on the cleanup.
    replaceToken(null);
    // The device is cleared before any network wait: closing the app right after leaves nobody in.
    const cleanup = clearDeviceForLogout();
    pendingCleanup = cleanup;
    const failed = await cleanup;
    // The home unmounts as soon as this is signedOut, so the login shows the failure.
    setState({
      status: "signedOut",
      notice: failed.includes("session") ? "logout_incomplete" : null,
    });
    if (token !== null) {
      // Best effort with the captured token; without network the API session expires on its own.
      void authApi.logout(api, token);
    }
    return failed.includes("session") ? { ok: false, failed: ["session"] } : { ok: true };
  }

  /** Clears everything; the session cleaner gets one more try. Returns what still failed. */
  async function clearDeviceForLogout(): Promise<string[]> {
    const { failed } = await clearLocalUserData({ scope: "account", cleaners });
    if (!failed.includes("session")) {
      return failed;
    }
    const retry = await clearLocalUserData({
      scope: "credential",
      cleaners: cleaners.filter((cleaner) => cleaner.name === "session"),
    });
    return retry.failed;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hydrate,
    signIn,
    logout,
    endSession,
    refreshUser,
    getToken: () => currentToken,
    accountScope: () =>
      currentToken === null ? null : { token: currentToken, signal: scope.signal },
    api,
  };
}

/** The app's store, with the platform storage and `EXPO_PUBLIC_API_URL`. */
export const sessionStore: SessionStore = createSessionStore({
  storage: deviceSession,
  accountOwner,
  cleaners: LOCAL_DATA_CLEANERS,
  fetch: expoFetch,
  baseUrl: API_BASE_URL,
  installMarker,
});
