import type { AuthUser } from "@rastreio/shared";
import type { FetchLike } from "@/api/client";
import { createWebSessionStorage } from "./session-storage.web";
import { type AuthState, createSessionStore, type SessionStore } from "./session-store";
import { createTabSync, pageEvents, tabSync } from "./tab-sync.web";

// Project `web` (jsdom): real `StorageEvent`, `PageTransitionEvent` and `window`.

const frames: HTMLIFrameElement[] = [];
const openStores: SessionStore[] = [];

/** Another tab: an iframe without `src` is another window of the same origin (same storage). */
function otherTabWindow(): Window {
  const frame = document.createElement("iframe");
  document.body.appendChild(frame);
  frames.push(frame);
  const other = frame.contentWindow;
  if (other === null) throw new Error("no iframe window");
  return other;
}

/** Resolves once `store` reaches a state that passes `predicate`; rejects after 1 s. */
function waitForState(store: SessionStore, predicate: (state: AuthState) => boolean) {
  return new Promise<AuthState>((resolve, reject) => {
    const check = () => {
      const state = store.getState();
      if (predicate(state)) {
        clearTimeout(timer);
        unsubscribe();
        resolve(state);
      }
    };
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`state never matched; last: ${store.getState().status}`));
    }, 1000);
    const unsubscribe = store.subscribe(check);
    check();
  });
}

beforeEach(() => {
  // jsdom fires `storage` with a timer of Node itself, outside Jest's fake clock.
  jest.useRealTimers();
  window.localStorage.clear();
});

afterEach(() => {
  for (const store of openStores.splice(0)) {
    store.dispose();
  }
  for (const frame of frames.splice(0)) {
    frame.remove();
  }
  window.localStorage.clear();
});

function setup() {
  const target = new EventTarget();
  const sync = createTabSync(() => target);
  const listener = jest.fn();
  const unsubscribe = sync.subscribe(listener);
  return { target, listener, unsubscribe };
}

describe("createTabSync", () => {
  it.each<[string, string | null, number]>([
    ["the session key", "rastreio.session", 1],
    ["a cleared storage (key null)", null, 1],
    ["the account owner key", "rastreio.account-owner", 0],
    ["another key", "something.else", 0],
  ])("storage event of %s → %i call(s)", (_label, key, calls) => {
    const { target, listener } = setup();
    target.dispatchEvent(new StorageEvent("storage", { key }));
    expect(listener).toHaveBeenCalledTimes(calls);
  });

  it.each<[string, boolean, number]>([
    ["restored from the bfcache (persisted)", true, 1],
    ["a normal load (not persisted)", false, 0],
  ])("pageshow %s → %i call(s)", (_label, persisted, calls) => {
    const { target, listener } = setup();
    target.dispatchEvent(new PageTransitionEvent("pageshow", { persisted }));
    expect(listener).toHaveBeenCalledTimes(calls);
  });

  it("a plain Event named storage or pageshow is ignored", () => {
    const { target, listener } = setup();
    target.dispatchEvent(new Event("storage"));
    target.dispatchEvent(new Event("pageshow"));
    expect(listener).not.toHaveBeenCalled();
  });

  it("unsubscribe removes both listeners", () => {
    const { target, listener, unsubscribe } = setup();
    unsubscribe();
    target.dispatchEvent(new StorageEvent("storage", { key: "rastreio.session" }));
    target.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(listener).not.toHaveBeenCalled();
  });

  it("without page events: subscribe does not throw and unsubscribe does nothing", () => {
    const getEvents = jest.fn(() => null);
    const sync = createTabSync(getEvents);
    expect(getEvents).not.toHaveBeenCalled();
    const unsubscribe = sync.subscribe(jest.fn());
    expect(getEvents).toHaveBeenCalledTimes(1);
    expect(() => unsubscribe()).not.toThrow();
  });
});

describe("pageEvents", () => {
  it.each<[string, unknown]>([
    ["undefined", undefined],
    ["null", null],
    ["an empty object", {}],
    ["an object with addEventListener only", { addEventListener: () => {} }],
    ["an object with non-function methods", { addEventListener: 1, removeEventListener: 2 }],
  ])("%s → null", (_label, candidate) => {
    expect(pageEvents(candidate)).toBeNull();
  });

  it("an EventTarget and the jsdom window → the object itself", () => {
    const target = new EventTarget();
    expect(pageEvents(target)).toBe(target);
    expect(pageEvents(window)).toBe(window);
  });
});

describe("tabSync of the module", () => {
  it("listens on the real window", () => {
    expect(tabSync).not.toBeNull();
    const listener = jest.fn();
    const unsubscribe = tabSync?.subscribe(listener);
    window.dispatchEvent(new StorageEvent("storage", { key: "rastreio.session" }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe?.();
    window.dispatchEvent(new StorageEvent("storage", { key: "rastreio.session" }));
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe("the store with the real browser storage and tab sync (plan 0013)", () => {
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

  /** No network: /auth/me fails, so the store stays on what it read (rule 10). */
  const offline: FetchLike = () => Promise.reject(new TypeError("Network request failed"));

  async function hydratedStore() {
    const { session, owner } = createWebSessionStorage(() => window.localStorage);
    const store = createSessionStore({
      storage: session,
      accountOwner: owner,
      cleaners: [],
      fetch: offline,
      baseUrl: "http://localhost:3000",
      installMarker: { clearIfReinstalled: async () => {} },
      tabSync,
    });
    openStores.push(store);
    await store.hydrate();
    return store;
  }

  it("finding 12c: the other window writes a value outside the format → signedOut, key removed", async () => {
    window.localStorage.setItem(
      "rastreio.session",
      JSON.stringify({ token: "A".repeat(43), user: USER_A }),
    );
    const store = await hydratedStore();
    expect(store.getState()).toEqual({ status: "signedIn", user: USER_A });
    otherTabWindow().localStorage.setItem("rastreio.session", "x");
    await waitForState(store, (state) => state.status === "signedOut");
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
    expect(window.localStorage.getItem("rastreio.session")).toBeNull();
  });

  it("the other window signs in B (owner, then session) → signedIn B", async () => {
    const store = await hydratedStore();
    expect(store.getState()).toEqual({ status: "signedOut", notice: null });
    const other = otherTabWindow();
    other.localStorage.setItem("rastreio.account-owner", USER_B.id);
    other.localStorage.setItem(
      "rastreio.session",
      JSON.stringify({ token: "B".repeat(43), user: USER_B }),
    );
    await waitForState(store, (state) => state.status === "signedIn");
    expect(store.getState()).toEqual({ status: "signedIn", user: USER_B });
    expect(store.getToken()).toBe("B".repeat(43));
  });
});
