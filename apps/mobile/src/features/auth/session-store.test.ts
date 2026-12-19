import { type AuthResponse, type AuthUser, authUserSchema } from "@rastreio/shared";
import type { FetchInit, FetchLike, FetchResponseLike } from "@/api/client";
import { memoryOwner, memorySession } from "@/test/memory-session";
import type { InstallMarker } from "./install-marker";
import type { LocalDataCleaner } from "./local-data";
import type { StoredSession } from "./session-format";
import { type AuthState, createSessionStore, type SessionStore } from "./session-store";
import type { TabSync } from "./tab-sync";

jest.mock("expo-secure-store", () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42 }));

const USER_A: AuthUser = {
  id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
  name: null,
  email: "ana@example.com",
  role: "driver",
  emailVerified: false,
  notifyByEmail: true,
};
const USER_B: AuthUser = {
  id: "0b7d4c2e-1a3f-4e5d-8c9b-2a1b3c4d5e6f",
  name: null,
  email: "bia@example.com",
  role: "shipper",
  emailVerified: true,
  notifyByEmail: true,
};
const TOKEN_A = "A".repeat(43);
const TOKEN_B = "B".repeat(43);
const SESSION_A: AuthResponse = { token: TOKEN_A, user: USER_A };
const SESSION_B: AuthResponse = { token: TOKEN_B, user: USER_B };

function json(status: number, body: unknown): FetchResponseLike {
  return {
    status,
    headers: { get: () => null },
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

type Call = {
  url: string;
  init: FetchInit;
  resolve: (response: FetchResponseLike) => void;
  reject: (error: Error) => void;
};

const allCalls: Call[] = [];
const openStores = new Set<SessionStore>();

afterEach(() => {
  // First no store hears another tab any more, so rejecting the requests below changes nothing.
  for (const store of openStores) {
    store.dispose();
  }
  openStores.clear();
  // Requests left unanswered would keep the client's 15 s timer alive after the test.
  for (const call of allCalls.splice(0)) {
    call.reject(new Error("test ended"));
  }
});

/** Every request waits until the test answers it, so the order of events is explicit. */
function controlledFetch() {
  const calls: Call[] = [];
  const fetch: FetchLike = (url, init) =>
    new Promise((resolve, reject) => {
      const call = { url, init, resolve, reject };
      calls.push(call);
      allCalls.push(call);
    });
  return { fetch, calls };
}

const noMarker: InstallMarker = { clearIfReinstalled: async () => {} };

function setup(
  options: {
    session?: StoredSession | null;
    owner?: string | null;
    /** Hears `session.otherTab` (another browser tab, plan 0013). */
    tabs?: boolean;
    /** Replaces the fake of `tabs`. */
    tabSync?: TabSync;
    installMarker?: InstallMarker;
  } = {},
) {
  const session = memorySession(options.session ?? null, { tabs: true });
  const owner = memoryOwner(options.owner ?? null);
  const http = controlledFetch();
  const events: string[] = [];
  const accountData = jest.fn(async () => {
    events.push("clear account data");
  });
  const cleaners: LocalDataCleaner[] = [
    { name: "session", scope: "credential", clear: () => session.storage.clear() },
    { name: "account-owner", scope: "account", clear: () => owner.storage.clear() },
    { name: "fake-queue", scope: "account", clear: accountData },
  ];
  const write = session.storage.write;
  session.storage.write = async (next) => {
    events.push("write session");
    await write(next);
  };
  const store = createSessionStore({
    storage: session.storage,
    accountOwner: owner.storage,
    cleaners,
    fetch: http.fetch,
    baseUrl: "http://localhost:3000",
    installMarker: options.installMarker ?? noMarker,
    tabSync: options.tabSync ?? (options.tabs === true ? session.tabSync : null),
  });
  openStores.add(store);
  return { store, session, owner, http, accountData, events };
}

/** Lets pending promise callbacks run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("hydrate", () => {
  it("without a session → signedOut", async () => {
    const { store, http } = setup();
    expect(store.getState()).toEqual({ status: "loading" });
    await store.hydrate();
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(http.calls).toHaveLength(0);
  });

  it("with a session → signedIn with the stored user before /auth/me answers", async () => {
    const { store, http, session } = setup({ session: SESSION_A });
    await store.hydrate();
    expect(store.getState()).toEqual({ status: "signedIn", user: USER_A });
    await flush();
    expect(http.calls).toHaveLength(1);
    expect(http.calls[0]?.url).toBe("http://localhost:3000/auth/me");
    expect(http.calls[0]?.init.headers.Authorization).toBe(`Bearer ${TOKEN_A}`);

    const verified = { ...USER_A, emailVerified: true };
    http.calls[0]?.resolve(json(200, { user: verified }));
    await flush();
    expect(store.getState()).toEqual({ status: "signedIn", user: verified });
    expect(session.current()).toEqual({ token: TOKEN_A, user: verified });
  });

  it("a storage that throws → signedOut, never stuck in loading", async () => {
    const { store, session } = setup({ session: SESSION_A });
    session.storage.failRead = true;
    await store.hydrate();
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
  });

  it("clears the secure data when the install marker is absent, before reading", async () => {
    const session = memorySession(SESSION_A);
    const owner = memoryOwner(USER_A.id);
    const marker: InstallMarker = { clearIfReinstalled: (clear) => clear() };
    const store = createSessionStore({
      storage: session.storage,
      accountOwner: owner.storage,
      cleaners: [],
      fetch: controlledFetch().fetch,
      baseUrl: "http://localhost:3000",
      installMarker: marker,
    });
    await store.hydrate();
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(owner.current()).toBeNull();
  });
});

describe("offline keeps the driver signed in", () => {
  it.each<[string, (call: Call) => void]>([
    ["a network error", (call) => call.reject(new Error("offline"))],
    ["a 500", (call) => call.resolve(json(500, { code: "internal_error" }))],
    ["an unexpected body", (call) => call.resolve(json(200, { nope: true }))],
  ])("/auth/me with %s → still signedIn, storage kept", async (_label, answer) => {
    const { store, http, session } = setup({ session: SESSION_A });
    await store.hydrate();
    await flush();
    const call = http.calls[0];
    if (call === undefined) throw new Error("no call");
    answer(call);
    await flush();
    expect(store.getState()).toEqual({ status: "signedIn", user: USER_A });
    expect(session.current()).toEqual(SESSION_A);
  });
});

describe("session expired (401)", () => {
  it("signs out with the notice, deletes the session, keeps the account data and its owner", async () => {
    const { store, http, session, owner, accountData } = setup({
      session: SESSION_A,
      owner: USER_A.id,
    });
    await store.hydrate();
    await flush();
    http.calls[0]?.resolve(json(401, { code: "unauthorized" }));
    await flush();
    expect(store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    expect(session.current()).toBeNull();
    expect(accountData).not.toHaveBeenCalled();
    expect(owner.current()).toBe(USER_A.id);
  });
});

describe("races (finding 3)", () => {
  it("a late 401 of session A does not end session B", async () => {
    const { store, http } = setup({ session: SESSION_A, owner: USER_A.id });
    await store.hydrate();
    await flush();
    const meOfA = http.calls[0];
    await expect(store.signIn(SESSION_B)).resolves.toEqual({ ok: true });
    meOfA?.resolve(json(401, { code: "unauthorized" }));
    await flush();
    expect(store.getState()).toEqual({ status: "signedIn", user: USER_B });
    expect(store.getToken()).toBe(TOKEN_B);
  });

  it("two simultaneous 401 clear once", async () => {
    const { store, http, session } = setup({ session: SESSION_A });
    const clear = jest.spyOn(session.storage, "clear");
    await store.hydrate();
    await flush();
    const other = store.api.request({ method: "GET", path: "/x", response: null, auth: true });
    await flush();
    http.calls[0]?.resolve(json(401, { code: "unauthorized" }));
    http.calls[1]?.resolve(json(401, { code: "unauthorized" }));
    await other;
    await flush();
    expect(clear).toHaveBeenCalledTimes(1);
    expect(store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
  });

  it("a 401 of the logout itself signs out without session_expired", async () => {
    const { store, http } = setup({ session: SESSION_A });
    await store.hydrate();
    await flush();
    http.calls[0]?.resolve(json(200, { user: USER_A }));
    await store.logout();
    await flush();
    http.calls[1]?.resolve(json(401, { code: "unauthorized" }));
    await flush();
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
  });
});

describe("switching accounts (finding 2)", () => {
  it("A's stored session + sign-in of B → account data cleared before the write", async () => {
    const { store, http, events, owner } = setup({ session: SESSION_A, owner: USER_A.id });
    await store.hydrate();
    await flush();
    http.calls[0]?.resolve(json(200, { user: USER_A }));
    await flush();
    events.length = 0;
    await store.signIn(SESSION_B);
    expect(events).toEqual(["clear account data", "write session"]);
    expect(owner.current()).toBe(USER_B.id);
  });

  it("A's account owner after a 401 + sign-in of B → account data cleared", async () => {
    const { store, accountData } = setup({ owner: USER_A.id });
    await store.hydrate();
    await store.signIn(SESSION_B);
    expect(accountData).toHaveBeenCalledTimes(1);
  });

  it("sign-in of A again after a 401 → account data kept (queue resumed)", async () => {
    const { store, http, accountData } = setup({ session: SESSION_A, owner: USER_A.id });
    await store.hydrate();
    await flush();
    http.calls[0]?.resolve(json(401, { code: "unauthorized" }));
    await flush();
    expect(store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    await expect(store.signIn({ token: "C".repeat(43), user: USER_A })).resolves.toEqual({
      ok: true,
    });
    expect(accountData).not.toHaveBeenCalled();
  });
});

describe("logout (finding 4)", () => {
  it("clears the device and signs out before the network answers", async () => {
    const { store, http, session, owner, accountData } = setup({
      session: SESSION_A,
      owner: USER_A.id,
    });
    await store.hydrate();
    await flush();
    http.calls[0]?.resolve(json(200, { user: USER_A }));
    await flush();

    await expect(store.logout()).resolves.toEqual({ ok: true });
    // The POST never answered, and nothing is left on the device.
    expect(session.current()).toBeNull();
    expect(owner.current()).toBeNull();
    expect(accountData).toHaveBeenCalledTimes(1);
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });

    await flush();
    const post = http.calls[1];
    expect(post?.url).toBe("http://localhost:3000/auth/logout");
    expect(post?.init.method).toBe("POST");
    expect(post?.init.headers).toEqual({ Authorization: `Bearer ${TOKEN_A}` });
  });

  it("retries the session cleaner once and reports a persistent failure", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { store, session } = setup({ session: SESSION_A });
    await store.hydrate();
    session.storage.failClear = 2;
    await expect(store.logout()).resolves.toEqual({ ok: false, failed: ["session"] });
    expect(store.getState()).toEqual({ status: "signedOut", notice: "logout_incomplete" });
    warn.mockRestore();
  });

  it("a single failure of the session cleaner is fixed by the retry", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const { store, session } = setup({ session: SESSION_A });
    await store.hydrate();
    session.storage.failClear = 1;
    await expect(store.logout()).resolves.toEqual({ ok: true });
    expect(session.current()).toBeNull();
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
    warn.mockRestore();
  });
});

describe("signIn", () => {
  it("writes and signs in", async () => {
    const { store, session } = setup();
    await store.hydrate();
    await expect(store.signIn(SESSION_A)).resolves.toEqual({ ok: true });
    expect(store.getState()).toEqual({ status: "signedIn", user: USER_A });
    expect(session.current()).toEqual(SESSION_A);
    expect(store.getToken()).toBe(TOKEN_A);
  });

  it("stays signed out and returns an error when the write fails", async () => {
    const { store, session } = setup();
    await store.hydrate();
    session.storage.failWrite = true;
    await expect(store.signIn(SESSION_A)).resolves.toEqual({ ok: false });
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(store.getToken()).toBeNull();
  });

  it("notifies subscribers with a new state reference", async () => {
    const { store } = setup();
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);
    await store.hydrate();
    const before = store.getState();
    await store.signIn(SESSION_A);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getState()).not.toBe(before);
    unsubscribe();
  });
});

describe("signIn over another session revokes it (plan 0014)", () => {
  /** Signed in as A through the hydrate, its /auth/me answered. */
  async function settledAsA() {
    const t = setup({ session: SESSION_A, owner: USER_A.id });
    await t.store.hydrate();
    await flush();
    t.http.calls[0]?.resolve(json(200, { user: USER_A }));
    await flush();
    return t;
  }

  const logoutCalls = (t: ReturnType<typeof setup>) =>
    t.http.calls.filter((call) => call.url === "http://localhost:3000/auth/logout");

  it("A then signIn(B) → POST /auth/logout with A's token after B's write; its 401 keeps B", async () => {
    const t = await settledAsA();
    t.session.storage.hold = true;
    const signingIn = t.store.signIn(SESSION_B);
    await flush(); // write(B) issued and held
    expect(logoutCalls(t)).toHaveLength(0);

    t.session.openGates();
    await expect(signingIn).resolves.toEqual({ ok: true });

    const [logout] = logoutCalls(t);
    expect(logoutCalls(t)).toHaveLength(1);
    expect(logout?.init.method).toBe("POST");
    expect(logout?.init.headers.Authorization).toBe(`Bearer ${TOKEN_A}`);
    logout?.resolve(json(401, { code: "unauthorized" }));
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
    expect(t.store.getToken()).toBe(TOKEN_B);
    expect(t.session.current()).toEqual(SESSION_B);
  });

  it("signIn without a previous session revokes nothing", async () => {
    const t = setup();
    await t.store.hydrate();
    await expect(t.store.signIn(SESSION_A)).resolves.toEqual({ ok: true });
    expect(logoutCalls(t)).toHaveLength(0);
  });

  it("A again with a new token revokes the old one; its 401 changes nothing", async () => {
    const t = await settledAsA();
    const newSession: AuthResponse = { token: "N".repeat(43), user: USER_A };
    await expect(t.store.signIn(newSession)).resolves.toEqual({ ok: true });

    const [logout] = logoutCalls(t);
    expect(logoutCalls(t)).toHaveLength(1);
    expect(logout?.init.headers.Authorization).toBe(`Bearer ${TOKEN_A}`);
    logout?.resolve(json(401, { code: "unauthorized" }));
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
    expect(t.store.getToken()).toBe(newSession.token);
    expect(t.session.current()).toEqual(newSession);
  });

  it("a signIn(B) that fails on the write also revokes A", async () => {
    const t = await settledAsA();
    t.session.storage.failWrite = true;
    await expect(t.store.signIn(SESSION_B)).resolves.toEqual({ ok: false });
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(logoutCalls(t).map((call) => call.init.headers.Authorization)).toEqual([
      `Bearer ${TOKEN_A}`,
    ]);
  });
});

describe("late answers of account A while signIn(B) writes (audit 1-2)", () => {
  async function signedInAsAWithMePending() {
    const t = setup({ session: SESSION_A, owner: USER_A.id });
    await t.store.hydrate();
    await flush();
    const meOfA = t.http.calls[0];
    if (meOfA === undefined) throw new Error("no /auth/me");
    t.session.storage.hold = true;
    const signingIn = t.store.signIn(SESSION_B);
    await flush(); // write(B) issued and held
    expect(t.session.current()).toEqual(SESSION_B);
    return { ...t, meOfA, signingIn };
  }

  it("a 401 of A does not clear B's session", async () => {
    const t = await signedInAsAWithMePending();
    t.meOfA.resolve(json(401, { code: "unauthorized" }));
    await flush();
    t.session.openGates();
    await expect(t.signingIn).resolves.toEqual({ ok: true });
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
    expect(t.session.current()).toEqual(SESSION_B);
    expect(t.owner.current()).toBe(USER_B.id);
  });

  it("a 200 of A does not overwrite B's session", async () => {
    const t = await signedInAsAWithMePending();
    t.meOfA.resolve(json(200, { user: USER_A }));
    await flush();
    t.session.openGates();
    await expect(t.signingIn).resolves.toEqual({ ok: true });
    await flush();
    t.session.openGates();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
    expect(t.session.current()).toEqual(SESSION_B);
    expect(t.owner.current()).toBe(USER_B.id);
  });
});

describe("failed account switch (audit 3-4)", () => {
  it("a write failure after the switch cleanup signs out and leaves nobody's data", async () => {
    const t = setup({ session: SESSION_A, owner: USER_A.id });
    await t.store.hydrate();
    t.session.storage.failWrite = true;
    await expect(t.store.signIn(SESSION_B)).resolves.toEqual({ ok: false });
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(t.store.getToken()).toBeNull();
    expect(t.session.current()).toBeNull();
    expect(t.owner.current()).toBeNull();
    expect(t.accountData).toHaveBeenCalled();
  });

  it("a cleaner that fails aborts the switch before anything of B is written", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const t = setup({ session: SESSION_A, owner: USER_A.id });
    await t.store.hydrate();
    t.accountData.mockRejectedValueOnce(new Error("busy"));
    await expect(t.store.signIn(SESSION_B)).resolves.toEqual({ ok: false });
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(t.store.getToken()).toBeNull();
    expect(t.session.current()).toBeNull();
    expect(t.owner.current()).not.toBe(USER_B.id);
    expect(t.events).not.toContain("write session");
    warn.mockRestore();
  });
});

describe("every token change drops older answers (replaceToken)", () => {
  it("a /auth/me in flight before a failed switch → its 200 changes neither state nor storage", async () => {
    const t = setup({ session: SESSION_A, owner: USER_A.id });
    await t.store.hydrate();
    await flush();
    const meOfA = t.http.calls[0];
    t.session.storage.failWrite = true;
    await expect(t.store.signIn(SESSION_B)).resolves.toEqual({ ok: false });
    t.session.storage.failWrite = false;
    meOfA?.resolve(json(200, { user: { ...USER_A, emailVerified: true } }));
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(t.store.getToken()).toBeNull();
    expect(t.session.current()).toBeNull();
  });
});

describe("account scope (rules 2.6, 4 and 5.1)", () => {
  it("signed out → null; signed in as A → A's token and a live signal", async () => {
    const { store } = setup();
    await store.hydrate();
    expect(store.accountScope()).toBeNull();
    await store.signIn(SESSION_A);
    const scope = store.accountScope();
    expect(scope?.token).toBe(TOKEN_A);
    expect(scope?.signal.aborted).toBe(false);
    expect(scope?.userId).toBe(USER_A.id);
  });

  it("taken as A, then signIn(B) → aborted; its next request never goes out", async () => {
    const { store, http } = setup();
    await store.hydrate();
    await store.signIn(SESSION_A);
    const scope = store.accountScope();
    if (scope === null) throw new Error("no scope");
    await store.signIn(SESSION_B);
    expect(scope.signal.aborted).toBe(true);
    const result = await store.api.request({
      method: "POST",
      path: "/x",
      response: null,
      auth: { token: scope.token },
      signal: scope.signal,
    });
    expect(result).toEqual({ ok: false, error: { kind: "network" } });
    // Only the revocation of A by the sign-in of B (plan 0014) went out.
    expect(http.calls.map((call) => call.url)).toEqual(["http://localhost:3000/auth/logout"]);
  });

  it("a request of A already sent carries A's token, and its 401 does not end B", async () => {
    const { store, http } = setup();
    await store.hydrate();
    await store.signIn(SESSION_A);
    const scope = store.accountScope();
    if (scope === null) throw new Error("no scope");
    const pending = store.api.request({
      method: "POST",
      path: "/x",
      response: null,
      auth: { token: scope.token },
      signal: scope.signal,
    });
    await flush();
    expect(http.calls[0]?.init.headers.Authorization).toBe(`Bearer ${TOKEN_A}`);
    await store.signIn(SESSION_B);
    expect(http.calls[0]?.init.signal.aborted).toBe(true);
    http.calls[0]?.resolve(json(401, { code: "unauthorized" }));
    await expect(pending).resolves.toEqual({ ok: false, error: { kind: "network" } });
    await flush();
    expect(store.getState()).toEqual({ status: "signedIn", user: USER_B });
    expect(store.getToken()).toBe(TOKEN_B);
  });

  it.each<[string, (t: ReturnType<typeof setup>) => Promise<unknown>]>([
    ["logout", (t) => t.store.logout()],
    ["endSession", (t) => t.store.endSession("session_expired")],
    [
      "a failed sign-in",
      (t) => {
        t.session.storage.failWrite = true;
        return t.store.signIn(SESSION_B);
      },
    ],
  ])("%s aborts the previous scope and leaves none", async (_label, change) => {
    const t = setup();
    await t.store.hydrate();
    await t.store.signIn(SESSION_A);
    const scope = t.store.accountScope();
    await change(t);
    expect(scope?.signal.aborted).toBe(true);
    expect(t.store.accountScope()).toBeNull();
  });

  it("null in the middle of a signIn (the write held): no action starts during the switch", async () => {
    const t = setup();
    await t.store.hydrate();
    await t.store.signIn(SESSION_A);
    t.session.storage.hold = true;
    const signingIn = t.store.signIn(SESSION_B);
    await flush(); // write(B) issued and held
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
    expect(t.store.accountScope()).toBeNull();
    t.session.openGates();
    await expect(signingIn).resolves.toEqual({ ok: true });
    expect(t.store.accountScope()?.token).toBe(TOKEN_B);
  });

  it("null in the middle of a logout (the cleanup held)", async () => {
    const t = setup();
    await t.store.hydrate();
    await t.store.signIn(SESSION_A);
    let release: (() => void) | undefined;
    t.accountData.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const loggingOut = t.store.logout();
    await flush();
    expect(release).toBeDefined();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
    expect(t.store.accountScope()).toBeNull();
    release?.();
    await expect(loggingOut).resolves.toEqual({ ok: true });
    expect(t.store.accountScope()).toBeNull();
  });

  it("signIn again of the same account aborts the previous scope; the new one is live", async () => {
    const { store } = setup();
    await store.hydrate();
    await store.signIn(SESSION_A);
    const before = store.accountScope();
    const again = { token: "C".repeat(43), user: USER_A };
    await store.signIn(again);
    const after = store.accountScope();
    expect(before?.signal.aborted).toBe(true);
    expect(after?.token).toBe(again.token);
    expect(after?.signal.aborted).toBe(false);
  });
});

describe("tab sync (plan 0013)", () => {
  const USER_C: AuthUser = {
    id: "3a9e5b1c-7d2f-4a6b-8e0c-5f4d3c2b1a09",
    name: null,
    email: "caio@example.com",
    role: "driver",
    emailVerified: true,
    notifyByEmail: true,
  };
  const TOKEN_C = "C".repeat(43);
  const SESSION_C: AuthResponse = { token: TOKEN_C, user: USER_C };

  type T = ReturnType<typeof setup>;

  /** Signed in as A through the hydrate, with its /auth/me still unanswered. */
  async function signedInAsA() {
    const t = setup({ session: SESSION_A, owner: USER_A.id, tabs: true });
    await t.store.hydrate();
    await flush();
    const meOfA = t.http.calls[0];
    if (meOfA === undefined) throw new Error("no /auth/me");
    return { ...t, meOfA };
  }

  /** Signed in as A, its /auth/me answered: nothing of the hydrate is left running. */
  async function settledAsA() {
    const t = await signedInAsA();
    t.meOfA.resolve(json(200, { user: USER_A }));
    await flush();
    return t;
  }

  const meCalls = (t: T) => t.http.calls.filter((call) => call.url.endsWith("/auth/me"));
  const bearer = (call: Call | undefined) => call?.init.headers.Authorization;

  /** Every state the listeners see from now on. */
  function recordStates(t: T): AuthState[] {
    const states: AuthState[] = [];
    t.store.subscribe(() => states.push(t.store.getState()));
    return states;
  }

  const isUserOf = (user: AuthUser) => (state: AuthState) =>
    state.status === "signedIn" && state.user.id === user.id;

  /** A cleaner (or the account data) whose next `clear` waits for `release`. */
  function holdNextAccountClear(t: T) {
    let release: () => void = () => {};
    t.accountData.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    return { release: () => release() };
  }

  describe("step 3: the other tab signed out", () => {
    it("signedIn → signedOut without a notice, no cleaner, owner kept, scope aborted", async () => {
      const t = await signedInAsA();
      const scope = t.store.accountScope();
      const clear = jest.spyOn(t.session.storage, "clear");
      t.session.otherTab.clear();
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      expect(clear).not.toHaveBeenCalled();
      expect(t.accountData).not.toHaveBeenCalled();
      expect(t.owner.current()).toBe(USER_A.id);
      expect(t.store.getToken()).toBeNull();
      expect(scope?.signal.aborted).toBe(true);
    });

    it("signedOut with session_expired keeps the notice", async () => {
      const t = await signedInAsA();
      await t.store.endSession("session_expired");
      t.session.otherTab.notify();
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    });
  });

  describe("step 4: the other tab signed in", () => {
    it("signedOut → signedIn as A, and one /auth/me with A's token", async () => {
      const t = setup({ tabs: true });
      await t.store.hydrate();
      await t.owner.storage.write(USER_A.id);
      t.session.otherTab.write(SESSION_A);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
      expect(t.store.getToken()).toBe(TOKEN_A);
      expect(meCalls(t).map(bearer)).toEqual([`Bearer ${TOKEN_A}`]);
    });

    it.each<[string, (t: T, session: StoredSession) => void]>([
      ["a storage event", (t, session) => t.session.otherTab.write(session)],
      [
        "a pageshow from the bfcache",
        (t, session) => {
          t.session.otherTab.write(session, { notify: false });
          t.session.otherTab.notify();
        },
      ],
    ])(
      "a new token of the same account (%s) → adopted, old scope aborted, one /auth/me; offline stays in",
      async (_label, change) => {
        const t = await settledAsA();
        const scope = t.store.accountScope();
        const again: StoredSession = { token: TOKEN_C, user: USER_A };
        change(t, again);
        await flush();
        expect(t.store.getToken()).toBe(TOKEN_C);
        expect(scope?.signal.aborted).toBe(true);
        const after = meCalls(t).slice(1);
        expect(after.map(bearer)).toEqual([`Bearer ${TOKEN_C}`]);
        after[0]?.reject(new Error("offline"));
        await flush();
        expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
        expect(t.session.current()).toEqual(again);
      },
    );

    it("A with /auth/me held, the other tab signs in B → B; A's late 200 and 401 change nothing", async () => {
      const t = await signedInAsA();
      const otherOfA = t.store.api.request({
        method: "GET",
        path: "/x",
        response: null,
        auth: true,
      });
      await flush();
      const requestOfA = t.http.calls[1];
      await t.owner.storage.write(USER_B.id);
      t.session.otherTab.write(SESSION_B);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
      t.meOfA.resolve(json(200, { user: { ...USER_A, emailVerified: true } }));
      await flush();
      requestOfA?.resolve(json(401, { code: "unauthorized" }));
      await otherOfA;
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
      expect(t.store.getToken()).toBe(TOKEN_B);
      expect(t.session.current()).toEqual(SESSION_B);
      expect(t.owner.current()).toBe(USER_B.id);
      expect(meCalls(t).map(bearer)).toEqual([`Bearer ${TOKEN_A}`, `Bearer ${TOKEN_B}`]);
    });
  });

  describe("contract G: the token this tab ended is never adopted again", () => {
    it("logout_incomplete, the other tab writes A's token again → still signed out", async () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      const t = await settledAsA();
      t.session.storage.failClear = 2;
      await expect(t.store.logout()).resolves.toEqual({ ok: false, failed: ["session"] });
      t.session.otherTab.write({ token: TOKEN_A, user: { ...USER_A, emailVerified: true } });
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: "logout_incomplete" });
      expect(t.store.getToken()).toBeNull();
      expect(meCalls(t)).toHaveLength(1);
      warn.mockRestore();
    });

    it("a successful logout, the other tab writes the same token of A → still signed out", async () => {
      const t = await settledAsA();
      await expect(t.store.logout()).resolves.toEqual({ ok: true });
      t.session.otherTab.write(SESSION_A);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      expect(meCalls(t)).toHaveLength(1);
    });

    it("a 401 whose session cleanup fails, then a re-read → still session_expired", async () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      const t = await signedInAsA();
      t.session.storage.failClear = 1;
      t.meOfA.resolve(json(401, { code: "unauthorized" }));
      await flush();
      expect(t.session.current()).toEqual(SESSION_A); // the dead token stayed on the device
      t.session.otherTab.notify();
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
      expect(t.store.getToken()).toBeNull();
      expect(meCalls(t)).toHaveLength(1);
      warn.mockRestore();
    });

    it("a later logout that captures no token keeps the guard of the earlier one", async () => {
      const t = await settledAsA();
      await t.store.logout();
      // Signed out already, so this one captures null, like a logout that waited for a 401's cleanup.
      await t.store.logout();
      t.session.otherTab.write(SESSION_A);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      expect(t.store.getToken()).toBeNull();
    });
  });

  describe("step 5: same token, the stored user changed", () => {
    // Typed per key: a new field in the schema breaks tsc until it gets an alternative here.
    const ALTERNATIVES: { [K in keyof AuthUser]: AuthUser[K] } = {
      id: USER_C.id,
      name: "Ana",
      email: "ana.nova@example.com",
      role: "shipper",
      emailVerified: true,
      notifyByEmail: false,
    };
    const isUserKey = (key: string): key is keyof AuthUser => key in ALTERNATIVES;

    it.each(Object.keys(authUserSchema.shape))(
      "only %s changes → new user, same token, no /auth/me, scope live",
      async (key) => {
        if (!isUserKey(key)) throw new Error(`no alternative for ${key}`);
        const t = await settledAsA();
        const scope = t.store.accountScope();
        const user: AuthUser = { ...USER_A, [key]: ALTERNATIVES[key] };
        expect(user).not.toEqual(USER_A);
        t.session.otherTab.write({ token: TOKEN_A, user });
        await flush();
        expect(t.store.getState()).toEqual({ status: "signedIn", user });
        expect(t.store.getToken()).toBe(TOKEN_A);
        expect(meCalls(t)).toHaveLength(1);
        expect(scope?.signal.aborted).toBe(false);
      },
    );

    it("the same session read again → no notice to listeners, scope live, its 401 still ends the session", async () => {
      const t = await settledAsA();
      const listener = jest.fn();
      t.store.subscribe(listener);
      const scope = t.store.accountScope();
      if (scope === null) throw new Error("no scope");
      t.session.otherTab.notify();
      await flush();
      expect(listener).not.toHaveBeenCalled();
      expect(scope.signal.aborted).toBe(false);
      const pending = t.store.api.request({
        method: "GET",
        path: "/x",
        response: null,
        auth: { token: scope.token },
        signal: scope.signal,
      });
      await flush();
      t.http.calls.at(-1)?.resolve(json(401, { code: "unauthorized" }));
      await pending;
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    });
  });

  describe("local transitions go first", () => {
    it("an event during signIn(B) with the write held → nothing until the end, then one re-read", async () => {
      const t = setup({ tabs: true });
      await t.store.hydrate();
      t.session.storage.hold = true;
      const signingIn = t.store.signIn(SESSION_B);
      await flush(); // write(B) issued and held
      const read = jest.spyOn(t.session.storage, "read");
      t.session.otherTab.notify();
      await flush();
      expect(read).not.toHaveBeenCalled();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      t.session.openGates();
      await expect(signingIn).resolves.toEqual({ ok: true });
      await flush();
      expect(read).toHaveBeenCalledTimes(1);
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
    });

    it("the other tab writes C after B's write, during signIn(B) → C is adopted after it", async () => {
      const t = setup({ tabs: true });
      await t.store.hydrate();
      t.session.storage.hold = true;
      const signingIn = t.store.signIn(SESSION_B);
      await flush();
      await t.owner.storage.write(USER_C.id);
      t.session.otherTab.write(SESSION_C);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      t.session.openGates();
      await signingIn;
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_C });
      expect(t.store.getToken()).toBe(TOKEN_C);
    });

    it("the other tab signs in B during a local logout → B is adopted after it", async () => {
      const t = await settledAsA();
      const held = holdNextAccountClear(t);
      const loggingOut = t.store.logout();
      await flush(); // session and owner cleared, the account data held
      await t.owner.storage.write(USER_B.id);
      t.session.otherTab.write(SESSION_B);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
      held.release();
      await loggingOut;
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
      expect(t.store.getToken()).toBe(TOKEN_B);
    });

    it("an event during the hydrate → read right after its final state", async () => {
      const t = setup({ tabs: true });
      const states = recordStates(t);
      const held = t.session.holdNextRead(); // the hydrate's own read: answers "nothing stored"
      const hydrating = t.store.hydrate();
      await flush();
      t.session.otherTab.write(SESSION_A);
      await flush();
      held.open();
      await hydrating;
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      await flush();
      expect(states).toEqual([
        { status: "signedOut", notice: null },
        { status: "signedIn", user: USER_A },
      ]);
    });

    it("executor: events during signIn → one re-read after it, never two reads at once", async () => {
      const t = setup({ tabs: true });
      await t.store.hydrate();
      t.session.storage.hold = true;
      const signingIn = t.store.signIn(SESSION_B);
      await flush();
      const read = jest.spyOn(t.session.storage, "read");
      t.session.otherTab.notify();
      t.session.otherTab.notify();
      t.session.otherTab.notify();
      const held = t.session.holdNextRead();
      t.session.openGates();
      await signingIn;
      await flush();
      expect(read).toHaveBeenCalledTimes(1); // three events, one re-read (held)
      t.session.otherTab.notify();
      t.session.otherTab.notify();
      await flush();
      expect(t.session.readsInFlight()).toBe(1);
      held.open();
      await flush();
      expect(read).toHaveBeenCalledTimes(2); // the events during the re-read: one more
      expect(t.session.maxReadsInFlight()).toBe(1);
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
    });
  });

  describe("step 2: a re-read older than a local transition is dropped", () => {
    /** A re-read started (held, with the value stored now), then `transition` runs and ends. */
    async function staleReadAround(t: T, transition: () => Promise<unknown>) {
      const held = t.session.holdNextRead();
      t.session.otherTab.notify();
      await flush(); // the re-read started and took its snapshot
      expect(t.session.readsInFlight()).toBe(1);
      const states = recordStates(t);
      await transition();
      const meBefore = meCalls(t).length;
      held.open();
      await flush();
      await flush();
      return { states, meAfter: meCalls(t).slice(meBefore) };
    }

    it("(a) signIn(B) in the middle → B, never A again", async () => {
      const t = await settledAsA();
      const { states, meAfter } = await staleReadAround(t, () => t.store.signIn(SESSION_B));
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
      expect(t.store.getToken()).toBe(TOKEN_B);
      expect(states.at(-1)).toEqual({ status: "signedIn", user: USER_B });
      expect(states.filter(isUserOf(USER_A))).toEqual([]);
      expect(meAfter.map(bearer)).not.toContain(`Bearer ${TOKEN_A}`);
    });

    // The stale value is C, written by the other tab: A is already blocked by the ended token.
    async function settledAsAWithCPending() {
      const t = await settledAsA();
      await t.owner.storage.write(USER_C.id);
      t.session.otherTab.write(SESSION_C, { notify: false });
      return t;
    }

    it("(b) logout in the middle → signedOut, never C", async () => {
      const t = await settledAsAWithCPending();
      const { states, meAfter } = await staleReadAround(t, () => t.store.logout());
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      expect(t.store.getToken()).toBeNull();
      expect(states.filter(isUserOf(USER_C))).toEqual([]);
      expect(meAfter.map(bearer)).not.toContain(`Bearer ${TOKEN_C}`);
    });

    it("(c) endSession in the middle → session_expired stays, never C", async () => {
      const t = await settledAsAWithCPending();
      const { states, meAfter } = await staleReadAround(t, () =>
        t.store.endSession("session_expired"),
      );
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
      expect(t.store.getToken()).toBeNull();
      expect(states.filter(isUserOf(USER_C))).toEqual([]);
      expect(meAfter.map(bearer)).not.toContain(`Bearer ${TOKEN_C}`);
    });
  });

  describe("contract C: refreshUser never writes over another tab", () => {
    it("A's /auth/me held, the other tab signs out quietly, then the 200 → nothing written back", async () => {
      const t = await signedInAsA();
      t.session.otherTab.clear({ notify: false });
      t.meOfA.resolve(json(200, { user: { ...USER_A, emailVerified: true } }));
      await flush();
      expect(t.session.current()).toBeNull();
      t.session.otherTab.notify();
      await flush();
      expect(t.session.current()).toBeNull();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      expect(t.owner.current()).toBe(USER_A.id);
    });

    it("A's /auth/me held, the other tab signs in B quietly, then the 200 → B stays and is adopted", async () => {
      const t = await signedInAsA();
      await t.owner.storage.write(USER_B.id);
      t.session.otherTab.write(SESSION_B, { notify: false });
      t.meOfA.resolve(json(200, { user: { ...USER_A, emailVerified: true } }));
      await flush();
      t.session.otherTab.notify();
      await flush();
      expect(t.session.current()).toEqual(SESSION_B);
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
      expect(t.owner.current()).toBe(USER_B.id);
    });

    it("the read before the write rejects → no write, the state of before", async () => {
      const t = await signedInAsA();
      t.session.storage.failRead = true;
      t.events.length = 0;
      t.meOfA.resolve(json(200, { user: { ...USER_A, emailVerified: true } }));
      await flush();
      expect(t.events).not.toContain("write session");
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
      expect(t.session.current()).toEqual(SESSION_A);
    });
  });

  describe("hydrate and the subscription", () => {
    it("clearIfReinstalled rejects while the other tab signs in B → B", async () => {
      let fail: (error: Error) => void = () => {};
      const t = setup({
        tabs: true,
        installMarker: {
          clearIfReinstalled: () =>
            new Promise<void>((_resolve, reject) => {
              fail = reject;
            }),
        },
      });
      const hydrating = t.store.hydrate();
      await t.owner.storage.write(USER_B.id);
      t.session.otherTab.write(SESSION_B);
      await flush();
      fail(new Error("keystore"));
      await hydrating;
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
      expect(t.store.getToken()).toBe(TOKEN_B);
    });

    it("a tabSync.subscribe that throws → hydrate resolves signed in with the stored session", async () => {
      const t = setup({
        session: SESSION_A,
        tabSync: {
          subscribe: () => {
            throw new Error("no page");
          },
        },
      });
      await expect(t.store.hydrate()).resolves.toBeUndefined();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
    });

    it("a re-read that rejects changes nothing; the next notice tries again", async () => {
      const t = await settledAsA();
      t.session.storage.failRead = true;
      await t.owner.storage.write(USER_B.id);
      t.session.otherTab.write(SESSION_B);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
      t.session.storage.failRead = false;
      t.session.otherTab.notify();
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
    });

    it("hydrate twice subscribes once; dispose unsubscribes and later events change nothing", async () => {
      const t = setup({ tabs: true });
      await Promise.all([t.store.hydrate(), t.store.hydrate()]);
      await t.store.hydrate();
      expect(t.session.listenerCount()).toBe(1);
      t.store.dispose();
      expect(t.session.listenerCount()).toBe(0);
      t.session.otherTab.write(SESSION_A);
      t.session.otherTab.notify();
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
    });

    it("without tabSync the hydrate is the native one and nothing is heard", async () => {
      const t = setup({ session: SESSION_A });
      await t.store.hydrate();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
      expect(t.session.listenerCount()).toBe(0);
      t.session.otherTab.write(SESSION_B);
      await flush();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
    });
  });

  describe("plan 0014: a 401 of an old token adopts another tab's newer session", () => {
    const NEW_TOKEN_A = "N".repeat(43);

    /** An authenticated request of this tab, answered with a 401 by the API. */
    async function answer401(t: T) {
      const request = t.store.api.request({
        method: "GET",
        path: "/x",
        response: null,
        auth: true,
      });
      await flush();
      const call = t.http.calls.find((candidate) => candidate.url.endsWith("/x"));
      if (call === undefined) throw new Error("no request");
      expect(bearer(call)).toBe(`Bearer ${TOKEN_A}`);
      call.resolve(json(401, { code: "unauthorized" }));
      await request;
      await flush();
    }

    /** Nothing in between: never signed out, never the session_expired notice. */
    const neverSignedOut = (states: AuthState[]) => {
      expect(states.length).toBeGreaterThan(0);
      for (const state of states) {
        expect(state.status).toBe("signedIn");
      }
    };

    it("same account: the other tab changed the password → the new token, nothing cleared", async () => {
      const t = await settledAsA();
      const states = recordStates(t);
      const clearSession = jest.spyOn(t.session.storage, "clear");
      // The `storage` event has not arrived yet when the 401 does.
      t.session.otherTab.write({ token: NEW_TOKEN_A, user: USER_A }, { notify: false });

      await answer401(t);

      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
      expect(t.store.getToken()).toBe(NEW_TOKEN_A);
      expect(t.session.current()).toEqual({ token: NEW_TOKEN_A, user: USER_A });
      expect(clearSession).not.toHaveBeenCalled();
      expect(t.accountData).not.toHaveBeenCalled();
      neverSignedOut(states);

      // The refused token is never adopted again, even if something writes it back.
      t.session.otherTab.write(SESSION_A);
      await flush();
      expect(t.store.getToken()).toBe(NEW_TOKEN_A);
      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
    });

    it("other account: the other tab signed in C → C, no cleaner run by this tab", async () => {
      const t = await settledAsA();
      const states = recordStates(t);
      const clearSession = jest.spyOn(t.session.storage, "clear");
      const clearOwner = jest.spyOn(t.owner.storage, "clear");
      await t.owner.storage.write(USER_C.id);
      t.session.otherTab.write(SESSION_C, { notify: false });

      await answer401(t);

      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_C });
      expect(t.store.getToken()).toBe(TOKEN_C);
      expect(t.session.current()).toEqual(SESSION_C);
      expect(t.owner.current()).toBe(USER_C.id);
      expect(clearSession).not.toHaveBeenCalled();
      expect(clearOwner).not.toHaveBeenCalled();
      expect(t.accountData).not.toHaveBeenCalled();
      neverSignedOut(states);
    });

    it.each<[string, (t: T) => void]>([
      ["the key is empty", (t) => t.session.otherTab.clear({ notify: false })],
      ["the key has the same token", () => {}],
      [
        "the read rejects",
        (t) => {
          t.session.storage.failRead = true;
        },
      ],
    ])("%s → signedOut with the notice and the credential cleanup", async (_label, arrange) => {
      const t = await settledAsA();
      const clearSession = jest.spyOn(t.session.storage, "clear");
      arrange(t);

      await answer401(t);

      expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
      expect(t.store.getToken()).toBeNull();
      expect(clearSession).toHaveBeenCalledTimes(1);
      expect(t.accountData).not.toHaveBeenCalled();
    });

    it("a signIn(B) while the 401's read is held → B stays signed in and stored", async () => {
      const t = await settledAsA();
      const read = t.session.holdNextRead();
      await answer401(t); // the 401 waits for its read of the key (still A)

      await expect(t.store.signIn(SESSION_B)).resolves.toEqual({ ok: true });
      read.open();
      await flush();

      expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
      expect(t.store.getToken()).toBe(TOKEN_B);
      expect(t.session.current()).toEqual(SESSION_B);
    });

    it("a logout while the 401's read is held → signed out without session_expired", async () => {
      const t = await settledAsA();
      const states = recordStates(t);
      const read = t.session.holdNextRead();
      await answer401(t);
      const clear = holdNextAccountClear(t);
      const loggingOut = t.store.logout();
      await flush(); // the logout holds the cleanup, still signedIn with no token

      read.open();
      await flush();
      clear.release();
      await expect(loggingOut).resolves.toEqual({ ok: true });

      expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
      expect(states.some((state) => state.status === "signedOut" && state.notice !== null)).toBe(
        false,
      );
    });

    it("endSession called directly still ends, even with a newer session stored", async () => {
      const t = await settledAsA();
      t.session.otherTab.write({ token: NEW_TOKEN_A, user: USER_A }, { notify: false });

      await t.store.endSession("session_expired");

      expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
      expect(t.store.getToken()).toBeNull();
    });
  });

  it("decision F: after adopting C, signIn(B) clears the account data once and writes B", async () => {
    const t = setup({ tabs: true });
    await t.store.hydrate();
    await t.owner.storage.write(USER_C.id);
    t.session.otherTab.write(SESSION_C);
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_C });
    await expect(t.store.signIn(SESSION_B)).resolves.toEqual({ ok: true });
    expect(t.accountData).toHaveBeenCalledTimes(1);
    expect(t.owner.current()).toBe(USER_B.id);
    expect(t.session.current()).toEqual(SESSION_B);
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
  });
});

describe("re-reading the account (plan 0017)", () => {
  /** Signed in as A through the hydrate, its /auth/me answered with A as stored. */
  async function settled() {
    const t = setup({ session: SESSION_A, owner: USER_A.id });
    await t.store.hydrate();
    await flush();
    t.http.calls[0]?.resolve(json(200, { user: USER_A }));
    await flush();
    t.events.length = 0;
    const listener = jest.fn();
    t.store.subscribe(listener);
    return { ...t, listener };
  }

  type Settled = Awaited<ReturnType<typeof settled>>;
  const meCalls = (t: Settled) => t.http.calls.filter((call) => call.url.endsWith("/auth/me"));
  /** Answers the last /auth/me sent. */
  const answerMe = (t: Settled, user: AuthUser) => meCalls(t).at(-1)?.resolve(json(200, { user }));

  it("the same user → no write and no notice to listeners", async () => {
    const t = await settled();
    const refreshing = t.store.refreshUser();
    await flush();
    answerMe(t, USER_A);
    await refreshing;
    expect(t.events).not.toContain("write session");
    expect(t.listener).not.toHaveBeenCalled();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
  });

  it("a different user → one write and one notice", async () => {
    const t = await settled();
    const verified = { ...USER_A, emailVerified: true };
    const refreshing = t.store.refreshUser();
    await flush();
    answerMe(t, verified);
    await refreshing;
    expect(t.events.filter((event) => event === "write session")).toHaveLength(1);
    expect(t.listener).toHaveBeenCalledTimes(1);
    expect(t.session.current()).toEqual({ token: TOKEN_A, user: verified });
  });

  it("three requestRefresh in a row → one /auth/me in flight, then only one more", async () => {
    const t = await settled();
    const before = meCalls(t).length;
    t.store.requestRefresh();
    t.store.requestRefresh();
    t.store.requestRefresh();
    await flush();
    expect(meCalls(t)).toHaveLength(before + 1);
    answerMe(t, USER_A);
    await flush();
    expect(meCalls(t)).toHaveLength(before + 2);
    const verified = { ...USER_A, emailVerified: true };
    answerMe(t, verified);
    await flush();
    expect(meCalls(t)).toHaveLength(before + 2);
    expect(t.store.getState()).toEqual({ status: "signedIn", user: verified });
  });

  it("dispose drops the queued re-read", async () => {
    const t = await settled();
    const before = meCalls(t).length;
    t.store.requestRefresh();
    t.store.requestRefresh();
    await flush();
    t.store.dispose();
    answerMe(t, USER_A);
    await flush();
    expect(meCalls(t)).toHaveLength(before + 1);
  });

  it("signed out → requestRefresh sends nothing", async () => {
    const { store, http } = setup();
    await store.hydrate();
    store.requestRefresh();
    await flush();
    expect(http.calls).toHaveLength(0);
  });
});

describe("endDeletedAccount (plan 0018)", () => {
  const NEW_TOKEN_A = "N".repeat(43);
  const DELETED_A = { token: TOKEN_A, userId: USER_A.id };

  /** Signed in as A (hearing the other tab), its /auth/me answered: nothing else running. */
  async function settledAsA() {
    const t = setup({ session: SESSION_A, owner: USER_A.id, tabs: true });
    await t.store.hydrate();
    await flush();
    t.http.calls[0]?.resolve(json(200, { user: USER_A }));
    await flush();
    const clearSession = jest.spyOn(t.session.storage, "clear");
    const clearOwner = jest.spyOn(t.owner.storage, "clear");
    return { ...t, clearSession, clearOwner };
  }

  type Settled = Awaited<ReturnType<typeof settledAsA>>;
  const urls = (t: Settled, path: string) => t.http.calls.filter((call) => call.url.endsWith(path));

  it("same account: clears every cleaner once, before the signedOut; no /auth/logout; idempotent", async () => {
    const t = await settledAsA();
    const storedWhenSignedOut: (StoredSession | null)[] = [];
    t.store.subscribe(() => {
      if (t.store.getState().status === "signedOut") {
        storedWhenSignedOut.push(t.session.current());
      }
    });

    await t.store.endDeletedAccount(DELETED_A);

    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(storedWhenSignedOut).toEqual([null]); // the device was cleared before the signedOut
    expect(t.clearSession).toHaveBeenCalledTimes(1);
    expect(t.clearOwner).toHaveBeenCalledTimes(1);
    expect(t.accountData).toHaveBeenCalledTimes(1);
    expect(t.owner.current()).toBeNull();
    expect(t.store.getToken()).toBeNull();

    await t.store.endDeletedAccount(DELETED_A);
    await flush();
    expect(t.accountData).toHaveBeenCalledTimes(1);
    expect(t.clearSession).toHaveBeenCalledTimes(1);
    expect(urls(t, "/auth/logout")).toHaveLength(0);
  });

  it.each<[string, (t: Settled) => void]>([
    [
      "the key is empty (another tab signed out quietly)",
      (t) => t.session.otherTab.clear({ notify: false }),
    ],
    [
      "a newer token of the same account",
      (t) => t.session.otherTab.write({ token: NEW_TOKEN_A, user: USER_A }, { notify: false }),
    ],
    [
      "the read rejects",
      (t) => {
        t.session.storage.failRead = true;
      },
    ],
  ])("same account, %s → cleared, account_deleted", async (_label, arrange) => {
    const t = await settledAsA();
    arrange(t);
    await t.store.endDeletedAccount(DELETED_A);
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(t.accountData).toHaveBeenCalledTimes(1);
    expect(t.owner.current()).toBeNull();
    t.session.storage.failRead = false;
    expect(t.session.current()).toBeNull();
  });

  it("contract G: the session cleaner fails twice → owner and queue cleared, account_deleted, never adopted again", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const t = await settledAsA();
    t.session.storage.failClear = 2;
    await t.store.endDeletedAccount(DELETED_A);
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(t.session.current()).toEqual(SESSION_A); // the dead token stayed on the device
    expect(t.owner.current()).toBeNull();
    expect(t.accountData).toHaveBeenCalledTimes(1);
    const meBefore = urls(t, "/auth/me").length;

    t.session.otherTab.write({ token: TOKEN_A, user: { ...USER_A, emailVerified: true } });
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(t.store.getToken()).toBeNull();
    expect(urls(t, "/auth/me")).toHaveLength(meBefore);
    warn.mockRestore();
  });

  it("one failure of the session cleaner: the retry runs only the session cleaner", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const t = await settledAsA();
    t.session.storage.failClear = 1;
    await t.store.endDeletedAccount(DELETED_A);
    expect(t.session.current()).toBeNull();
    expect(t.clearSession).toHaveBeenCalledTimes(2);
    expect(t.accountData).toHaveBeenCalledTimes(1);
    expect(t.clearOwner).toHaveBeenCalledTimes(1);
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    warn.mockRestore();
  });

  it("a session_expired gets no retry: one failure leaves the session (as before)", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    const t = await settledAsA();
    t.session.storage.failClear = 1;
    await t.store.endSession("session_expired");
    expect(t.clearSession).toHaveBeenCalledTimes(1);
    expect(t.session.current()).toEqual(SESSION_A);
    warn.mockRestore();
  });

  it("another account stored by another tab, not read yet → nothing cleared, then B is adopted without a notice", async () => {
    const t = await settledAsA();
    await t.owner.storage.write(USER_B.id);
    t.session.otherTab.write(SESSION_B, { notify: false });

    await t.store.endDeletedAccount(DELETED_A);
    await flush();

    expect(t.clearSession).not.toHaveBeenCalled();
    expect(t.clearOwner).not.toHaveBeenCalled();
    expect(t.accountData).not.toHaveBeenCalled();
    expect(t.session.current()).toEqual(SESSION_B);
    expect(t.owner.current()).toBe(USER_B.id);
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
    expect(t.store.getToken()).toBe(TOKEN_B);
  });

  it("a concurrent 401 of the same token ended it first → promoted to account_deleted, owner cleared", async () => {
    const t = await settledAsA();
    const refreshing = t.store.refreshUser();
    await flush();
    urls(t, "/auth/me")
      .at(-1)
      ?.resolve(json(401, { code: "unauthorized" }));
    await refreshing;
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    expect(t.owner.current()).toBe(USER_A.id);

    await t.store.endDeletedAccount(DELETED_A);

    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "account_deleted" });
    expect(t.owner.current()).toBeNull();
    expect(t.accountData).toHaveBeenCalledTimes(1);
    expect(urls(t, "/auth/logout")).toHaveLength(0);
  });

  it("a session_expired of another token, or another session stored after it → nothing", async () => {
    const t = await settledAsA();
    // The other tab signed in A again: adopted; then the API refused the new token.
    t.session.otherTab.write({ token: NEW_TOKEN_A, user: USER_A });
    await flush();
    expect(t.store.getToken()).toBe(NEW_TOKEN_A);
    t.session.otherTab.clear({ notify: false });
    const request = t.store.api.request({ method: "GET", path: "/x", response: null, auth: true });
    await flush();
    urls(t, "/x")[0]?.resolve(json(401, { code: "unauthorized" }));
    await request;
    await flush();
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    const sessionClears = t.clearSession.mock.calls.length;

    await t.store.endDeletedAccount(DELETED_A); // the old token: not the one that ended
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    expect(t.clearSession).toHaveBeenCalledTimes(sessionClears);
    expect(t.accountData).not.toHaveBeenCalled();

    // The token that ended, but another tab stored a session after it.
    t.session.otherTab.write(SESSION_B, { notify: false });
    await t.store.endDeletedAccount({ token: NEW_TOKEN_A, userId: USER_A.id });
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: "session_expired" });
    expect(t.clearSession).toHaveBeenCalledTimes(sessionClears);
    expect(t.accountData).not.toHaveBeenCalled();
    expect(t.session.current()).toEqual(SESSION_B);
  });

  it("a logout first → stays signedOut without a notice, no cleaner and no /auth/logout more", async () => {
    const t = await settledAsA();
    await expect(t.store.logout()).resolves.toEqual({ ok: true });
    await flush();
    expect(t.accountData).toHaveBeenCalledTimes(1);

    await t.store.endDeletedAccount(DELETED_A);
    await flush();

    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(t.accountData).toHaveBeenCalledTimes(1);
    expect(t.clearSession).toHaveBeenCalledTimes(1);
    expect(urls(t, "/auth/logout")).toHaveLength(1);
  });
});

describe("replaceUser (AC-03.3, ADR 0056)", () => {
  /** Signed in as A, its /auth/me answered: nothing of the hydrate is left running. */
  async function settledAsA() {
    const t = setup({ session: SESSION_A, owner: USER_A.id, tabs: true });
    await t.store.hydrate();
    await flush();
    t.http.calls[0]?.resolve(json(200, { user: USER_A }));
    await flush();
    t.events.length = 0;
    return t;
  }

  it("changes the user, keeps the token and the scope, writes the storage for the other tabs", async () => {
    const t = await settledAsA();
    const callsBefore = t.http.calls.length;
    const scope = t.store.accountScope();
    const listener = jest.fn();
    t.store.subscribe(listener);
    const updated: AuthUser = { ...USER_A, name: "Ana" };

    await t.store.replaceUser(updated);

    expect(t.store.getState()).toEqual({ status: "signedIn", user: updated });
    expect(t.store.getToken()).toBe(TOKEN_A);
    expect(t.session.current()).toEqual({ token: TOKEN_A, user: updated });
    expect(t.owner.current()).toBe(USER_A.id);
    expect(scope?.signal.aborted).toBe(false);
    expect(t.store.accountScope()?.token).toBe(TOKEN_A);
    expect(listener).toHaveBeenCalled();
    // The write is what tells another tab to adopt the same token with the newer user.
    expect(t.events).toContain("write session");
    expect(t.http.calls).toHaveLength(callsBefore);
    expect(t.accountData).not.toHaveBeenCalled();
  });

  it("a response of another account (different id) is ignored", async () => {
    const t = await settledAsA();
    const listener = jest.fn();
    t.store.subscribe(listener);

    await t.store.replaceUser({ ...USER_B, name: "Outra" });

    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_A });
    expect(t.store.getToken()).toBe(TOKEN_A);
    expect(t.session.current()).toEqual(SESSION_A);
    expect(listener).not.toHaveBeenCalled();
    expect(t.events).not.toContain("write session");
  });

  it("signed out: ignored", async () => {
    const t = setup();
    await t.store.hydrate();

    await t.store.replaceUser({ ...USER_A, name: "Ana" });

    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(t.session.current()).toBeNull();
    expect(t.events).not.toContain("write session");
  });

  it("a logout while the write is held clears the device and leaves no session stored", async () => {
    const t = await settledAsA();
    const updated: AuthUser = { ...USER_A, name: "Ana" };
    t.session.storage.hold = true;
    const replacing = t.store.replaceUser(updated);
    await flush(); // write issued and held

    await expect(t.store.logout()).resolves.toEqual({ ok: true });
    t.session.openGates();
    await replacing;
    await flush();

    expect(t.session.current()).toBeNull();
    expect(t.store.getToken()).toBeNull();
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
  });

  it("native order: the held write lands after the logout cleared the device → cleared again", async () => {
    const t = await settledAsA();
    const updated: AuthUser = { ...USER_A, name: "Ana" };
    t.session.storage.hold = true;
    const replacing = t.store.replaceUser(updated);
    await flush(); // write issued and held

    await expect(t.store.logout()).resolves.toEqual({ ok: true });
    // The secure store finished the write after the delete: the ended session is back on disk.
    t.session.otherTab.write({ token: TOKEN_A, user: updated }, { notify: false });
    t.session.openGates();
    await replacing;
    await flush();

    expect(t.session.current()).toBeNull();
    expect(t.store.getState()).toEqual({ status: "signedOut", notice: null });
  });

  it.each<[string, StoredSession, AuthUser]>([
    ["another account", SESSION_B, USER_B],
    ["a new token of the same account", { token: "N".repeat(43), user: USER_A }, USER_A],
  ])(
    "another tab stored %s while replaceUser read the storage → not overwritten, the stored session is adopted",
    async (_label, stored, expectedUser) => {
      const t = await settledAsA();
      const read = t.session.holdNextRead();
      const replacing = t.store.replaceUser({ ...USER_A, name: "Ana" });
      await flush(); // the first read is held with the old snapshot

      await t.owner.storage.write(stored.user.id);
      t.session.otherTab.write(stored, { notify: false });
      read.open();
      await replacing;
      await flush();

      expect(t.session.current()).toEqual(stored);
      expect(t.store.getToken()).toBe(stored.token);
      expect(t.store.getState()).toEqual({ status: "signedIn", user: expectedUser });
    },
  );

  it("another tab already stored another token: replaceUser does not overwrite it", async () => {
    const t = await settledAsA();
    await t.owner.storage.write(USER_B.id);
    t.session.otherTab.write(SESSION_B, { notify: false });

    await t.store.replaceUser({ ...USER_A, name: "Ana" });
    await flush();

    expect(t.session.current()).toEqual(SESSION_B);
    expect(t.store.getToken()).toBe(TOKEN_B);
    expect(t.store.getState()).toEqual({ status: "signedIn", user: USER_B });
  });

  it("a /auth/me sent before replaceUser never brings the old name back", async () => {
    const t = await settledAsA();
    const refreshing = t.store.refreshUser();
    await flush();
    const updated: AuthUser = { ...USER_A, name: "Ana" };

    await t.store.replaceUser(updated);
    expect(t.store.getState()).toEqual({ status: "signedIn", user: updated });
    expect(t.session.current()).toEqual({ token: TOKEN_A, user: updated });

    const late = t.http.calls.filter((call) => call.url === "http://localhost:3000/auth/me").at(-1);
    late?.resolve(json(200, { user: USER_A }));
    await refreshing;
    await flush();

    expect(t.store.getState()).toEqual({ status: "signedIn", user: updated });
    expect(t.session.current()).toEqual({ token: TOKEN_A, user: updated });
    expect(t.events.filter((event) => event === "write session")).toHaveLength(1);
  });
});
