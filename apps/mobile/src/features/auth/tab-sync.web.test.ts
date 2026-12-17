import { createTabSync, pageEvents, tabSync } from "./tab-sync.web";

// Project `web` (jsdom): real `StorageEvent`, `PageTransitionEvent` and `window`.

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
