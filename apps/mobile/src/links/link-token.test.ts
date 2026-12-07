import { RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH } from "@rastreio/shared";
import {
  createLinkTokenStore,
  type LinkEnv,
  type LinkTokenStore,
  startLinkTokenCapture,
} from "./link-token";

/** Same shape as the API tokens: 32 random bytes in base64url (43 characters). */
const TOKEN = `${"a".repeat(21)}-_${"Z".repeat(20)}`;
const OTHER_TOKEN = "b".repeat(43);

type FakeEnv = LinkEnv & {
  /** What happened, in order: "read hash" and the `replaceState` calls. */
  log: string[];
  replaceState: jest.Mock;
};

/** A page at `pathname` + `hash`; `replaceState` moves it to the new path without a hash. */
function fakeEnv(pathname: string, hash: string): FakeEnv {
  const log: string[] = [];
  let currentPath = pathname;
  let currentHash = hash;
  const replaceState = jest.fn((_state: unknown, _unused: string, url?: string | URL | null) => {
    log.push(`replaceState ${String(url)}`);
    currentPath = String(url);
    currentHash = "";
  });
  return {
    log,
    replaceState,
    location: {
      get pathname() {
        return currentPath;
      },
      get hash() {
        log.push("read hash");
        return currentHash;
      },
    },
    history: { replaceState },
  };
}

const consoleMethods = ["log", "info", "warn", "error", "debug"] as const;
let consoleSpies: jest.SpyInstance[] = [];

beforeEach(() => {
  consoleSpies = consoleMethods.map((method) =>
    jest.spyOn(console, method).mockImplementation(() => {}),
  );
});

afterEach(() => {
  // Rules 2.6 and 13: the token never reaches a log.
  for (const spy of consoleSpies) {
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  }
});

describe("capture", () => {
  it("keeps the token and takes the fragment out of the URL once, after reading it", () => {
    const store = createLinkTokenStore();
    const env = fakeEnv(RESET_PASSWORD_PATH, `#token=${TOKEN}`);

    store.capture(env);

    expect(store.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
    expect(env.replaceState).toHaveBeenCalledTimes(1);
    expect(env.replaceState).toHaveBeenCalledWith(null, "", RESET_PASSWORD_PATH);
    expect(env.log).toEqual(["read hash", `replaceState ${RESET_PASSWORD_PATH}`]);
  });

  it.each([
    [VERIFY_EMAIL_PATH, VERIFY_EMAIL_PATH],
    [`${RESET_PASSWORD_PATH}/`, RESET_PASSWORD_PATH],
    [`${VERIFY_EMAIL_PATH}/`, VERIFY_EMAIL_PATH],
  ] as const)("captures on %s", (pathname, path) => {
    const store = createLinkTokenStore();
    const env = fakeEnv(pathname, `#token=${TOKEN}`);

    store.capture(env);

    expect(store.get(path)).toBe(TOKEN);
    expect(env.replaceState).toHaveBeenCalledTimes(1);
    expect(env.replaceState).toHaveBeenCalledWith(null, "", pathname);
  });

  it.each(["/login", "/", "/reset-password-x", "/reset-password/x", "/verify"])(
    "neither reads nor changes the URL of %s",
    (pathname) => {
      const store = createLinkTokenStore();
      const env = fakeEnv(pathname, `#token=${TOKEN}`);

      store.capture(env);

      expect(env.log).toEqual([]);
      expect(store.get(RESET_PASSWORD_PATH)).toBeNull();
      expect(store.get(VERIFY_EMAIL_PATH)).toBeNull();
    },
  );

  it("does nothing on a link path without a fragment", () => {
    const store = createLinkTokenStore();
    const env = fakeEnv(RESET_PASSWORD_PATH, "");

    store.capture(env);

    expect(env.replaceState).not.toHaveBeenCalled();
    expect(store.get(RESET_PASSWORD_PATH)).toBeNull();
  });

  it.each(["#foo=1", "#", "#token="])("takes %s out of the URL and keeps nothing", (hash) => {
    const store = createLinkTokenStore();
    const listener = jest.fn();
    store.subscribe(listener);
    const env = fakeEnv(RESET_PASSWORD_PATH, hash);

    store.capture(env);

    expect(env.replaceState).toHaveBeenCalledWith(null, "", RESET_PASSWORD_PATH);
    expect(store.get(RESET_PASSWORD_PATH)).toBeNull();
    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps a damaged token raw, so the screen can say the link is incomplete", () => {
    const store = createLinkTokenStore();

    store.capture(fakeEnv(RESET_PASSWORD_PATH, "#token=%E0%A4%A"));

    expect(store.get(RESET_PASSWORD_PATH)).toBe("%E0%A4%A");
  });
});

describe("store", () => {
  function storeWith(path: string, token: string): LinkTokenStore {
    const store = createLinkTokenStore();
    store.capture(fakeEnv(path, `#token=${token}`));
    return store;
  }

  it("forgets only its own path", () => {
    const store = storeWith(RESET_PASSWORD_PATH, TOKEN);
    store.capture(fakeEnv(VERIFY_EMAIL_PATH, `#token=${OTHER_TOKEN}`));

    store.forget(RESET_PASSWORD_PATH);

    expect(store.get(RESET_PASSWORD_PATH)).toBeNull();
    expect(store.get(VERIFY_EMAIL_PATH)).toBe(OTHER_TOKEN);
  });

  it("returns the same token on every read (StrictMode reads twice)", () => {
    const store = storeWith(RESET_PASSWORD_PATH, TOKEN);

    expect(store.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
    expect(store.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
  });

  it("tells the listeners about a new value and a forget, not about the same token again", () => {
    const store = createLinkTokenStore();
    const listener = jest.fn();
    store.subscribe(listener);

    store.capture(fakeEnv(RESET_PASSWORD_PATH, `#token=${TOKEN}`));
    expect(listener).toHaveBeenCalledTimes(1);

    store.capture(fakeEnv(RESET_PASSWORD_PATH, `#token=${TOKEN}`));
    expect(listener).toHaveBeenCalledTimes(1);

    store.capture(fakeEnv(RESET_PASSWORD_PATH, `#token=${OTHER_TOKEN}`));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.get(RESET_PASSWORD_PATH)).toBe(OTHER_TOKEN);

    store.forget(RESET_PASSWORD_PATH);
    expect(listener).toHaveBeenCalledTimes(3);

    store.forget(RESET_PASSWORD_PATH);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("stops telling a listener after its unsubscribe", () => {
    const store = createLinkTokenStore();
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);

    unsubscribe();
    store.capture(fakeEnv(RESET_PASSWORD_PATH, `#token=${TOKEN}`));

    expect(listener).not.toHaveBeenCalled();
  });

  it("shares nothing between two stores", () => {
    const first = storeWith(RESET_PASSWORD_PATH, TOKEN);
    const second = createLinkTokenStore();

    expect(second.get(RESET_PASSWORD_PATH)).toBeNull();
    second.capture(fakeEnv(RESET_PASSWORD_PATH, `#token=${OTHER_TOKEN}`));
    expect(first.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
  });
});

describe("startLinkTokenCapture", () => {
  type CaptureWindow = Parameters<typeof startLinkTokenCapture>[0];

  /** A page whose URL can change, with real event dispatch. */
  function fakeWindow(pathname: string, hash: string) {
    const events = new EventTarget();
    let path = pathname;
    let fragment = hash;
    const replaceState = jest.fn((_state: unknown, _unused: string, url?: string | URL | null) => {
      path = String(url);
      fragment = "";
    });
    const page = {
      location: {
        get pathname() {
          return path;
        },
        get hash() {
          return fragment;
        },
      },
      history: { replaceState },
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    };
    /** A fragment-only navigation: the URL changes, then `popstate` fires. */
    const navigate = (to: string, toHash: string) => {
      path = to;
      fragment = toHash;
      events.dispatchEvent(new Event("popstate"));
    };
    // The fake location and history only have what the capture uses.
    return { win: page as unknown as CaptureWindow, page, replaceState, navigate };
  }

  it("captures at once and on every popstate", () => {
    const store = createLinkTokenStore();
    const { win, page, navigate } = fakeWindow(RESET_PASSWORD_PATH, `#token=${TOKEN}`);

    const stop = startLinkTokenCapture(win, store);
    expect(store.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
    expect(page.location.hash).toBe("");

    navigate(RESET_PASSWORD_PATH, `#token=${OTHER_TOKEN}`);
    expect(store.get(RESET_PASSWORD_PATH)).toBe(OTHER_TOKEN);
    expect(page.location.hash).toBe("");
    stop();
  });

  it("stops capturing after the returned unsubscribe", () => {
    const store = createLinkTokenStore();
    const { win, page, replaceState, navigate } = fakeWindow("/login", "");

    const stop = startLinkTokenCapture(win, store);
    stop();
    navigate(RESET_PASSWORD_PATH, `#token=${TOKEN}`);

    expect(store.get(RESET_PASSWORD_PATH)).toBeNull();
    expect(replaceState).not.toHaveBeenCalled();
    expect(page.location.hash).toBe(`#token=${TOKEN}`);
  });
});
