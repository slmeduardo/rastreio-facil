import type { AuthResponse, AuthUser } from "@rastreio/shared";
import { fetch as expoFetch } from "expo/fetch";
import * as authApi from "@/api/auth-api";
import { type ApiClient, createApiClient, type FetchLike, type RequestScope } from "@/api/client";
import { deviceHeaders } from "@/api/device-headers";
import { API_BASE_URL } from "@/config/api-url";
import { createCoalescedRunner } from "./coalesced-runner";
import { type InstallMarker, installMarker } from "./install-marker";
import {
  type CleanupScope,
  clearLocalUserData,
  LOCAL_DATA_CLEANERS,
  type LocalDataCleaner,
} from "./local-data";
import { serializeSession } from "./session-format";
import {
  type AccountOwnerStorage,
  accountOwner,
  deviceSession,
  type SessionStorage,
  type StoredSession,
} from "./session-storage";
import { type TabSync, tabSync } from "./tab-sync";

/** Why the session ended, shown by the login screen. */
export type SessionEndNotice = "session_expired";

/**
 * Also shown by the login: the logout could not delete the device session (plan 0010), or the
 * account was deleted (plan 0018, `endDeletedAccount`).
 */
export type SignedOutNotice = SessionEndNotice | "logout_incomplete" | "account_deleted";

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
 * `userId` tells an aborted action whether the account is still the same (plan 0017): a new token
 * of the same account keeps the screen mounted, so it says the action did not finish.
 */
export type AccountScope = RequestScope & { userId: string };

export type SessionStore = {
  getState(): AuthState;
  subscribe(listener: () => void): () => void;
  hydrate(): Promise<void>;
  signIn(response: AuthResponse): Promise<SignInResult>;
  logout(): Promise<LogoutResult>;
  endSession(notice: SessionEndNotice): Promise<void>;
  /**
   * The API deleted the account (plan 0018, a `204`): `deleted` is the scope the request started
   * in. Reads the stored session first: the same account leaves with the "account_deleted" notice,
   * the device cleared before the `signedOut`; another account stored by another tab is adopted,
   * nothing cleared; a `session_expired` of the same token becomes "account_deleted". Never calls
   * `/auth/logout` (the API already deleted every session).
   */
  endDeletedAccount(deleted: Pick<AccountScope, "token" | "userId">): Promise<void>;
  /**
   * Replaces the signed-in user with a newer snapshot of the same account (AC-03.3, ADR 0056):
   * keeps the token and the account scope, writes the session for the other tabs, and ignores a
   * different account, no session, a token changed meanwhile (another tab or a cleanup) or a
   * storage that holds another token. Runs as a transition so a tab re-read waits for the write,
   * and bumps `userEpoch` so a `/auth/me` sent before the PATCH never brings the old name back.
   */
  replaceUser(user: AuthUser): Promise<void>;
  refreshUser(): Promise<void>;
  /**
   * Re-reads the account (plan 0017: focus, foreground): a burst becomes at most one `GET /auth/me`
   * in flight and one queued, and a request during a read is never lost.
   */
  requestRefresh(): void;
  getToken(): string | null;
  /** The current account, for an action that must not outlive it; `null` when signed out. */
  accountScope(): AccountScope | null;
  /** The single API client: same token and same "session expired" path for screens and tasks. */
  api: ApiClient;
  /** Stops hearing other tabs and drops the queued re-reads. Only tests call it. */
  dispose(): void;
};

export type SessionStoreOptions = {
  storage: SessionStorage;
  accountOwner: AccountOwnerStorage;
  cleaners: readonly LocalDataCleaner[];
  fetch: FetchLike;
  baseUrl: string;
  installMarker: InstallMarker;
  /** Device headers of the installation (part 17); tests may omit or pass a stub. */
  deviceHeaders?: () => Promise<Record<string, string>>;
  /** Web: hears other tabs (plan 0013). Native and most tests: absent or `null`. */
  tabSync?: TabSync | null;
};

/**
 * A `401` keeps the account data (resumed by the same account). A deleted account does not end
 * here: `endDeletedAccount` reads the stored session and clears the "account" scope.
 */
const END_SESSION_SCOPE: Record<SessionEndNotice, CleanupScope> = {
  session_expired: "credential",
};

/** Same user for the stored format: no hand-written field list (smells 6 of plan 0012). */
function sameUser(a: AuthUser, b: AuthUser): boolean {
  const token = "x".repeat(43); // any valid token: only the user part differs
  return serializeSession({ token, user: a }) === serializeSession({ token, user: b });
}

/**
 * Owner of the session outside React: the background tasks of plan 0026 run without the tree and
 * need the same token, client and "session expired" path. React only observes it (auth-context).
 *
 * The state may go from signedIn (A) straight to signedIn (B), without signedOut in between (a
 * sign-in over another account's session). AccountStack then starts the signed-in area over:
 * its components (mounted again) and its navigation (back to "/"). Any in-memory cache per account
 * (from plan 0024 on) must also be reset when `user.id` changes, not only on signedOut.
 *
 * On the web another tab may sign in or out (plan 0013): `tabSync` asks for a re-read of the stored
 * session, which runs only between local transitions (sign-in, logout, session end, hydrate) and
 * adopts what it finds, without asking and without a notice. The last write wins.
 */
export function createSessionStore(options: SessionStoreOptions): SessionStore {
  const { storage, cleaners } = options;
  let state: AuthState = { status: "loading" };
  // Assigned only by replaceToken.
  let currentToken: string | null = null;
  // Bumped by every token change (replaceToken): a /auth/me answer of an older generation is
  // dropped, so a late answer of account A never overwrites the session of account B.
  let generation = 0;
  // Bumped by every replaceUser: a /auth/me sent before the PATCH is dropped, so its late answer
  // never brings the old name back.
  let userEpoch = 0;
  // Aborted and replaced by every token change (replaceToken): ends the actions of the account.
  let scope = new AbortController();
  let hydration: Promise<void> | null = null;
  // A sign-in waits for a cleanup still running, so it never wipes the session it just wrote.
  let pendingCleanup: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  // Sign-ins, logouts, session ends and the hydrate running now: a re-read waits for them.
  let transitionsInFlight = 0;
  // The token this tab ended (logout or 401): a re-read never adopts it again (contract G).
  let endedToken: string | null = null;
  // The token the API refused (401) while another tab had already stored a newer session: still
  // the current one until the re-read adopts that session, and never adopted again (plan 0014).
  let deadToken: string | null = null;
  let unsubscribeTabs: () => void = () => {};
  const runner = createCoalescedRunner(applyStoredSession, () => transitionsInFlight === 0);
  // Always allowed: `refreshUser` itself drops an answer older than a token change.
  const refreshRunner = createCoalescedRunner(refreshUser, () => true);

  async function inTransition<T>(run: () => Promise<T>): Promise<T> {
    transitionsInFlight += 1;
    try {
      return await run();
    } finally {
      transitionsInFlight -= 1;
      if (transitionsInFlight === 0) {
        runner.resume(); // a re-read asked for meanwhile runs after the final state
      }
    }
  }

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
    ...(options.deviceHeaders === undefined ? {} : { getDeviceHeaders: options.deviceHeaders }),
    onSessionExpired: (sentToken) => {
      // A 401 of a request sent with a previous token never ends the current session.
      if (sentToken === currentToken) {
        void handleExpiredToken(sentToken);
      }
    },
  });

  // A token is current only signed in (`enter` sets both in the same tick).
  function accountScope(): AccountScope | null {
    return currentToken === null || state.status !== "signedIn"
      ? null
      : { token: currentToken, signal: scope.signal, userId: state.user.id };
  }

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
    if (hydration === null) {
      try {
        unsubscribeTabs = options.tabSync?.subscribe(() => runner.request()) ?? (() => {});
      } catch {
        // No sync in this tab; the session itself still opens.
      }
      hydration = inTransition(() =>
        hydrateOnce().catch(() => {
          // Never stay in "loading".
          leave(null);
        }),
      );
    }
    return hydration;
  }

  /**
   * Another tab may have changed the stored session (or this page is back from the bfcache): adopt
   * what is stored now. Runs through the runner, never during a local transition.
   */
  async function applyStoredSession(): Promise<void> {
    const startedAt = generation;
    await pendingCleanup;
    const stored = await storage.read(); // rejects → the runner swallows it: nothing changes
    if (generation !== startedAt || transitionsInFlight > 0) {
      runner.request(); // a local transition won the race; read again after it
      return;
    }
    if (stored === null) {
      if (state.status === "signedIn") {
        // Signed out in another tab: no cleanup (that tab cleared its own) and no notice.
        leave(null);
      }
      return; // signedOut keeps its notice (session_expired)
    }
    if (
      stored.token !== currentToken &&
      stored.token !== endedToken &&
      stored.token !== deadToken
    ) {
      // No local cleanup: every device cleaner was reviewed for the adoption
      // (`ADOPTION_REVIEWED_CLEANERS` in local-data-coverage.test.ts). Plan 0024 hooks
      // `onAccountChange` here and in `signIn`.
      enter(stored.token, stored.user);
      // The stored value may be old (a page back from the bfcache): the API confirms the account.
      void refreshUser();
      return;
    }
    if (
      stored.token === currentToken &&
      state.status === "signedIn" &&
      !sameUser(state.user, stored.user)
    ) {
      // Same token, newer user (a refresh in another tab): no token change, the scope stays live.
      setState({ status: "signedIn", user: stored.user });
    }
  }

  async function replaceUserOnce(user: AuthUser): Promise<void> {
    if (state.status !== "signedIn" || currentToken === null || state.user.id !== user.id) {
      return;
    }
    const token = currentToken;
    const startedAt = generation;
    // Drops a /auth/me that started before this replacement (its answer may have the old name).
    userEpoch += 1;
    const stillCurrent = (): boolean =>
      generation === startedAt &&
      currentToken === token &&
      state.status === "signedIn" &&
      state.user.id === user.id;
    const storedTokenIsCurrent = async (): Promise<"ok" | "changed" | "unknown"> => {
      try {
        const stored = await storage.read();
        return stored?.token === token ? "ok" : "changed";
      } catch {
        return "unknown";
      }
    };

    // Check before writing. A slow read may answer with a snapshot taken before another tab wrote
    // the session, so read again: the second read starts after the first one resolved.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const check = await storedTokenIsCurrent();
      if (check === "unknown" || !stillCurrent()) {
        return; // unknown storage or a transition won: never write over it, nor change state
      }
      if (check === "changed") {
        runner.request(); // another tab changed the session: adopt it instead of writing over it
        return;
      }
    }
    try {
      await storage.write({ token, user });
    } catch {
      // The state still gets the new user below; the next launch or /auth/me corrects the stored one.
    }
    if (!stillCurrent()) {
      // A logout, a 401 or a deletion won while the write was in flight. On native the clear and
      // this write may land in any order: if the ended token is what the device kept, clear again.
      if (endedToken === token && (await storedTokenIsCurrent()) === "ok") {
        try {
          await storage.clear();
        } catch {
          // The re-read never adopts an ended token (`endedToken`); the next launch's /auth/me ends it.
        }
      }
      return;
    }
    const after = await storedTokenIsCurrent();
    if (after === "unknown" || !stillCurrent()) {
      return;
    }
    if (after === "changed") {
      runner.request(); // another tab changed the session during the write
      return;
    }
    setState({ status: "signedIn", user });
  }

  async function refreshUser(): Promise<void> {
    const token = currentToken;
    const startedAt = generation;
    const startedEpoch = userEpoch;
    if (token === null) {
      return;
    }
    const result = await authApi.me(api);
    // Network, 5xx or an unexpected body: stay signed in (offline). A 401 already went through
    // onSessionExpired. A sign-in, logout, session end or replaceUser that started meanwhile wins.
    if (
      !result.ok ||
      generation !== startedAt ||
      currentToken !== token ||
      userEpoch !== startedEpoch
    ) {
      return;
    }
    let stored: StoredSession | null;
    try {
      stored = await storage.read();
    } catch {
      return; // unknown storage: never write over it
    }
    if (generation !== startedAt || currentToken !== token || userEpoch !== startedEpoch) {
      return;
    }
    if (stored?.token !== token) {
      runner.request(); // another tab changed the session: adopt it instead of writing over it
      return;
    }
    const user = result.data.user;
    if (state.status === "signedIn" && sameUser(state.user, user) && sameUser(stored.user, user)) {
      return; // nothing changed: no write and no render of every `useAuth` (plan 0017)
    }
    // State first, then the write, both in this same tick: a sign-in starting later writes after it.
    setState({ status: "signedIn", user });
    try {
      await storage.write({ token, user });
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

  /**
   * Signing in over another session ends it for real (rule 3, "sair é sair"): the previous token is
   * revoked on the API, not only dropped from the device, also when the sign-in fails (that account
   * already left this device). Best effort, like the logout; its 401 is ignored, because the token
   * is no longer the current one (`onSessionExpired`).
   */
  async function signInOnce(response: AuthResponse): Promise<SignInResult> {
    const previousToken = currentToken;
    const result = await replaceSession(response);
    if (previousToken !== null && previousToken !== response.token) {
      void authApi.logout(api, previousToken);
    }
    return result;
  }

  async function replaceSession(response: AuthResponse): Promise<SignInResult> {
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

  async function endSessionOnce(notice: SessionEndNotice): Promise<void> {
    if (state.status !== "signedIn") {
      return; // Idempotent: several 401 at once clear once.
    }
    if (currentToken !== null) {
      // Even if the cleanup below fails, a re-read never signs in with this token again.
      endedToken = currentToken;
    }
    leave(notice);
    const cleanup = clearLocalUserData({ scope: END_SESSION_SCOPE[notice], cleaners });
    pendingCleanup = cleanup;
    await cleanup;
  }

  /**
   * The API refused the current token. Another tab may have stored a newer session in the meantime
   * (a password change there ends every session of the account and writes the new one): then this
   * tab adopts it through the re-read, without clearing anything or signing out. Otherwise (nothing
   * stored, the same token, or a read that fails) the session ends as before.
   *
   * Transitions are not serialized (`inTransition` only counts them): a sign-in or a logout may run
   * while this one waits, so the token is checked again after every `await`.
   */
  async function handleExpiredTokenOnce(sentToken: string): Promise<void> {
    const stored = await readSessionQuietly();
    if (currentToken !== sentToken) {
      return; // the token changed meanwhile: whoever changed it decided, this 401 is about an old one
    }
    if (stored !== null && stored.token !== sentToken && stored.token !== endedToken) {
      deadToken = sentToken;
      runner.request(); // runs after this transition
      return;
    }
    await endSessionOnce("session_expired");
  }

  async function logoutOnce(): Promise<LogoutResult> {
    await pendingCleanup;
    const token = currentToken;
    if (token !== null) {
      // Never adopted again by a re-read, even if the session stays on the device (contract G).
      endedToken = token;
    }
    // signedOut only at the end: its notice depends on the cleanup.
    replaceToken(null);
    // The device is cleared before any network wait: closing the app right after leaves nobody in.
    const cleanup = clearAccountData();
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

  /**
   * Plan 0018, after the `204` of `POST /auth/account/delete` sent with `deleted.token`. The stored
   * session is read before anything is cleared (like `handleExpiredTokenOnce`), and the decision
   * uses the state after that read: transitions are not serialized.
   */
  async function endDeletedAccountOnce(
    deleted: Pick<AccountScope, "token" | "userId">,
  ): Promise<void> {
    const stored = await readSessionQuietly();
    const current = accountScope();
    if (current !== null && current.userId === deleted.userId) {
      // The deleted token, or a newer one of the same account (dead too).
      if (stored !== null && stored.user.id !== deleted.userId) {
        // Another tab signed in another account and this one has not read it yet: its session
        // and owner are not this account's to clear. The re-read adopts it after this transition.
        deadToken = current.token;
        runner.request();
        return;
      }
      // Never adopted again by a re-read, even if the session stays on the device (contract G).
      endedToken = current.token;
      // signedIn with no token until the cleanup ends (like the logout): no scope, and a late 401
      // is ignored by `onSessionExpired`.
      replaceToken(null);
      // Cleared before the signedOut: closing the app midway leaves no session of the account.
      const cleanup = clearAccountData();
      pendingCleanup = cleanup;
      await cleanup;
      setState({ status: "signedOut", notice: "account_deleted" });
      return;
    }
    if (
      state.status === "signedOut" &&
      state.notice === "session_expired" &&
      endedToken === deleted.token &&
      (stored === null || stored.token === deleted.token)
    ) {
      // A concurrent 401 of this same token ended it first, with the "credential" scope only: the
      // account is gone, so the notice says so and the owner (and its data) leaves too.
      setState({ status: "signedOut", notice: "account_deleted" });
      const cleanup = pendingCleanup.then(() => clearAccountData());
      pendingCleanup = cleanup;
      await cleanup;
    }
    // Anything else (another account signed in, a logout, already deleted, another token's
    // session_expired, or a newer session stored by another tab): whoever changed it decided.
  }

  const signIn = (response: AuthResponse) => inTransition(() => signInOnce(response));
  const logout = () => inTransition(logoutOnce);
  const endSession = (notice: SessionEndNotice) => inTransition(() => endSessionOnce(notice));
  const endDeletedAccount = (deleted: Pick<AccountScope, "token" | "userId">) =>
    inTransition(() => endDeletedAccountOnce(deleted));
  const replaceUser = (user: AuthUser) => inTransition(() => replaceUserOnce(user));
  const handleExpiredToken = (sentToken: string) =>
    inTransition(() => handleExpiredTokenOnce(sentToken));

  /**
   * Clears everything of the account (logout, deleted account); the session cleaner gets one more
   * try. Returns what still failed: only the session result is merged, so when the retry works the
   * failures of the other cleaners are not returned (no caller reads them today).
   */
  async function clearAccountData(): Promise<string[]> {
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
    endDeletedAccount,
    replaceUser,
    refreshUser,
    requestRefresh: () => refreshRunner.request(),
    getToken: () => currentToken,
    accountScope,
    api,
    dispose() {
      unsubscribeTabs();
      runner.cancel();
      refreshRunner.cancel();
    },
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
  deviceHeaders,
  tabSync,
});
