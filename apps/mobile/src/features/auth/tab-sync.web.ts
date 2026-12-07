import { SESSION_KEY } from "./session-format";
import type { TabSync } from "./tab-sync"; // type only: erased, so Metro's platform pick is moot

/** Where the page hears about other tabs: `window` in the browser, an `EventTarget` in tests. */
export type PageEvents = Pick<EventTarget, "addEventListener" | "removeEventListener">;

function hasPageEvents(candidate: unknown): candidate is PageEvents {
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    "addEventListener" in candidate &&
    typeof candidate.addEventListener === "function" &&
    "removeEventListener" in candidate &&
    typeof candidate.removeEventListener === "function"
  );
}

/** `candidate` only when it has both methods; `null` for Node, Jest's native global or `{}`. */
export function pageEvents(candidate: unknown): PageEvents | null {
  return hasPageEvents(candidate) ? candidate : null;
}

function isSessionChange(event: Event): boolean {
  if (event instanceof PageTransitionEvent) {
    // Back from the bfcache: this page missed the events of while it was stored.
    return event.type === "pageshow" && event.persisted;
  }
  // Only the session key means another tab signed in or out (null: the whole browser storage was
  // cleared); the store reads the owner itself when it needs it.
  return event instanceof StorageEvent && (event.key === SESSION_KEY || event.key === null);
}

const EVENTS = ["storage", "pageshow"] as const;

/**
 * The browser tells the other tabs of the same origin when one writes or removes the session (the
 * `storage` event, never in the tab that wrote). `getEvents` is read on `subscribe`, so importing
 * this module without a page (static render) does not break.
 */
export function createTabSync(getEvents: () => PageEvents | null): TabSync {
  return {
    subscribe(listener) {
      const events = getEvents();
      if (events === null) {
        return () => {};
      }
      const onEvent = (event: Event) => {
        if (isSessionChange(event)) {
          listener();
        }
      };
      for (const type of EVENTS) {
        events.addEventListener(type, onEvent);
      }
      return () => {
        for (const type of EVENTS) {
          events.removeEventListener(type, onEvent);
        }
      };
    },
  };
}

export const tabSync: TabSync | null = createTabSync(() =>
  pageEvents(typeof window === "undefined" ? undefined : window),
);
