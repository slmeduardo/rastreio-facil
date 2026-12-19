import type { AuthUser } from "@rastreio/shared";
import { waitFor } from "@testing-library/react-native";
import { type AuthState, type SessionStore, sessionStore } from "./session-store";

// Project `web` (jsdom): the app's own store, wired by the module (plan 0013, testability 3). One
// case only: the store is a module singleton that subscribes to the real window once.

// No network: `/auth/me` rejects, as offline.
jest.mock("expo/fetch", () => ({
  fetch: jest.fn(() => Promise.reject(new TypeError("Network request failed"))),
}));

const USER_A: AuthUser = {
  id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
  name: null,
  email: "ana@example.com",
  role: "driver",
  emailVerified: false,
  notifyByEmail: true,
};

const frames: HTMLIFrameElement[] = [];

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

/** Lets the rejected fetch reach the store (only after its call was awaited by condition). */
const afterTheRejection = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(() => {
  // jsdom fires `storage` with a timer of Node itself, outside Jest's fake clock.
  jest.useRealTimers();
});

afterEach(() => {
  sessionStore.dispose();
  window.localStorage.clear();
  for (const frame of frames.splice(0)) {
    frame.remove();
  }
});

describe("sessionStore of the app (web)", () => {
  it("hears the other tab: signs in as A and stays in when /auth/me has no network", async () => {
    await sessionStore.hydrate();
    expect(sessionStore.getState()).toEqual({ status: "signedOut", notice: null });

    const other = otherTabWindow();
    other.localStorage.setItem("rastreio.account-owner", USER_A.id);
    other.localStorage.setItem(
      "rastreio.session",
      JSON.stringify({ token: "A".repeat(43), user: USER_A }),
    );
    await waitForState(sessionStore, (state) => state.status === "signedIn");
    expect(sessionStore.getState()).toEqual({ status: "signedIn", user: USER_A });

    // The /auth/me of the adoption went out and failed for lack of network: still signed in.
    const { fetch } = jest.requireMock<{ fetch: jest.Mock }>("expo/fetch");
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    expect(String(fetch.mock.calls[0]?.[0])).toBe("http://localhost:3000/auth/me");
    await afterTheRejection();
    expect(sessionStore.getState()).toEqual({ status: "signedIn", user: USER_A });
    expect(sessionStore.getToken()).toBe("A".repeat(43));
  });
});
