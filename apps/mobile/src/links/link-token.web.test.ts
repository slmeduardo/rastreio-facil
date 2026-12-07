import { RESET_PASSWORD_PATH } from "@rastreio/shared";
// The router's own adapter, by its internal path on purpose: this test breaks when the router
// changes how it reads the URL on `popstate`.
import { createBrowserHistoryAdapter } from "expo-router/build/global-state/browserHistoryAdapter";
import { createLinkTokenStore, startLinkTokenCapture } from "./link-token";

// Project `web` (jsdom): real `location`, `history`, `popstate` and `hashchange`.

/** Same shape as the API tokens: 32 random bytes in base64url (43 characters). */
const TOKEN = `${"a".repeat(21)}-_${"Z".repeat(20)}`;

const cleanups: (() => void)[] = [];

beforeEach(() => {
  // jsdom fires `popstate` and `hashchange` of a fragment navigation in a `setTimeout(0)`.
  jest.useFakeTimers();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it("takes the token out of the URL of a cold open", () => {
  const store = createLinkTokenStore();
  window.history.pushState(null, "", `${RESET_PASSWORD_PATH}#token=${TOKEN}`);

  cleanups.push(startLinkTokenCapture(window, store));

  expect(window.location.href).toBe(`${window.location.origin}${RESET_PASSWORD_PATH}`);
  expect(window.location.href).not.toContain("#");
  expect(window.history.state).toBeNull();
  expect(store.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
});

it("clears a fragment navigation before the router reads it", () => {
  const store = createLinkTokenStore();
  window.history.replaceState(null, "", RESET_PASSWORD_PATH);
  // Same order as the app: the capture (src/entry.ts) is registered before the router.
  cleanups.push(startLinkTokenCapture(window, store));
  const routerChanges = jest.fn();
  cleanups.push(createBrowserHistoryAdapter().listen(routerChanges));
  const hashChanges = jest.fn();
  window.addEventListener("hashchange", hashChanges);
  cleanups.push(() => window.removeEventListener("hashchange", hashChanges));
  const replaceState = jest.spyOn(window.history, "replaceState");

  // A link pasted into a tab already on the link path: only the fragment changes.
  window.location.hash = `token=${TOKEN}`;
  jest.advanceTimersByTime(0);

  expect(routerChanges).toHaveBeenCalledTimes(1);
  expect(routerChanges).toHaveBeenCalledWith(
    expect.objectContaining({ path: RESET_PASSWORD_PATH }),
  );
  expect(window.location.hash).toBe("");
  expect(store.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
  // The `hashchange` fallback also ran, found no fragment and changed nothing.
  expect(hashChanges).toHaveBeenCalledTimes(1);
  expect(replaceState).toHaveBeenCalledTimes(1);
});
