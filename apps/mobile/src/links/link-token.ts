import { LINK_TOKEN_PATHS, type LinkTokenPath, readLinkFragment } from "@rastreio/shared";

// Boot file (plan 0014): `src/entry.ts` loads it before the router, so it only imports
// `@rastreio/shared` (entry.test.ts checks the list). No log: the token never reaches a console.

/** What the capture reads and writes: the page's `location` and `history`, or fakes in tests. */
export type LinkEnv = {
  location: Pick<Location, "pathname" | "hash">;
  history: Pick<History, "replaceState">;
};

/** The tokens of the email links, in memory only: reloading the page loses them. */
export type LinkTokenStore = {
  /** Takes the token out of the URL of a link path and keeps it. */
  capture(env: LinkEnv): void;
  get(path: LinkTokenPath): string | null;
  /** The link screens call it only after the final result. */
  forget(path: LinkTokenPath): void;
  /** Called when a kept token changes; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
};

/** The link path of `pathname` (a trailing `/` is ignored), or null for any other page. */
function linkTokenPath(pathname: string): LinkTokenPath | null {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  return LINK_TOKEN_PATHS.find((candidate) => candidate === path) ?? null;
}

export function createLinkTokenStore(): LinkTokenStore {
  const tokens = new Map<LinkTokenPath, string>();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  return {
    capture({ location, history }) {
      const pathname = location.pathname;
      const path = linkTokenPath(pathname);
      if (path === null) return;
      const hash = location.hash;
      if (hash === "") return;
      const token = readLinkFragment(hash);
      // Any fragment on a link path leaves the URL, token or not: no `#token=` stays in the bar,
      // the history or the browser sync. `null` state: the router gives the entry its id.
      history.replaceState(null, "", pathname);
      if (token === null || tokens.get(path) === token) return;
      tokens.set(path, token);
      notify();
    },
    get(path) {
      return tokens.get(path) ?? null;
    },
    forget(path) {
      if (tokens.delete(path)) {
        notify();
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The app's instance: the capture module writes it, the link screens (0015, 0016) read it. */
export const linkTokens: LinkTokenStore = createLinkTokenStore();

/** The page events the capture listens to; `hashchange` is a fallback for a browser without `popstate`. */
const CAPTURE_EVENTS = ["popstate", "hashchange"] as const;

/**
 * Captures now and on every `popstate` (and `hashchange` as a fallback); returns the unsubscribe.
 * Registered before the router, so on a fragment-only navigation (a link pasted into a tab already
 * on the link path) this `popstate` listener runs first and the router reads a URL without the hash.
 */
export function startLinkTokenCapture(
  win: Pick<Window, "location" | "history" | "addEventListener" | "removeEventListener">,
  store: LinkTokenStore,
): () => void {
  const capture = () => store.capture(win);
  capture();
  for (const type of CAPTURE_EVENTS) {
    win.addEventListener(type, capture);
  }
  return () => {
    for (const type of CAPTURE_EVENTS) {
      win.removeEventListener(type, capture);
    }
  };
}
