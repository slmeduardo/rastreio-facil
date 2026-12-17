import type { AuthResponse, AuthUser } from "@rastreio/shared";
import type { FetchInit, FetchLike, FetchResponseLike } from "@/api/client";
import { memoryOwner, memorySession } from "@/test/memory-session";
import type { InstallMarker } from "./install-marker";
import type { LocalDataCleaner } from "./local-data";
import type { StoredSession } from "./session-format";
import { createSessionStore } from "./session-store";

jest.mock("expo-secure-store", () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42 }));

const USER_A: AuthUser = {
  id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
  email: "ana@example.com",
  role: "driver",
  emailVerified: false,
};
const USER_B: AuthUser = {
  id: "0b7d4c2e-1a3f-4e5d-8c9b-2a1b3c4d5e6f",
  email: "bia@example.com",
  role: "shipper",
  emailVerified: true,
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

// Requests left unanswered would keep the client's 15 s timer alive after the test.
afterEach(() => {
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

function setup(options: { session?: StoredSession | null; owner?: string | null } = {}) {
  const session = memorySession(options.session ?? null);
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
    installMarker: noMarker,
  });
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
    expect(http.calls).toHaveLength(0);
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
