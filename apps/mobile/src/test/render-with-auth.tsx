import type { AuthResponse, AuthUser } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { type RenderRouterResult, renderRouter } from "expo-router/testing-library";
import type { ReactElement } from "react";
import type { FetchInit, FetchLike, FetchResponseLike } from "@/api/client";
import type { LocalDataCleaner } from "@/features/auth/local-data";
import type {
  AccountOwnerStorage,
  SessionStorage,
  StoredSession,
} from "@/features/auth/session-format";
import { createSessionStore, type SessionStore } from "@/features/auth/session-store";
import { AppRoot } from "@/navigation/app-root";

// Screen tests mount the real routes (src/app) with the real root (AppRoot) over an in-memory
// session store. `renderRouter` turns on fake timers by itself: wait with `flush()`/`advance(ms)`.

export const DRIVER: AuthUser = {
  id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
  email: "ana@example.com",
  role: "driver",
  emailVerified: false,
};
export const SHIPPER: AuthUser = {
  id: "0b7d4c2e-1a3f-4e5d-8c9b-2a1b3c4d5e6f",
  email: "bia@example.com",
  role: "shipper",
  emailVerified: true,
};
export const DRIVER_SESSION: AuthResponse = { token: "A".repeat(43), user: DRIVER };
export const SHIPPER_SESSION: AuthResponse = { token: "B".repeat(43), user: SHIPPER };

/** A scripted answer: a response, a rejected fetch (no network), or no answer until released. */
export type Reply =
  | { status: number; body?: unknown; headers?: Record<string, string> }
  | "network"
  | "hold";

export type FetchCall = {
  /** `"POST /auth/login"`. */
  route: string;
  url: string;
  init: FetchInit;
  /** Answers a held call. */
  answer(reply: Exclude<Reply, "hold">): void;
};

const openCalls = new Set<FetchCall>();

function toResponse(reply: { status: number; body?: unknown; headers?: Record<string, string> }) {
  const headers = reply.headers ?? {};
  const response: FetchResponseLike = {
    status: reply.status,
    headers: { get: (name) => headers[name] ?? null },
    text: () => Promise.resolve(reply.body === undefined ? "" : JSON.stringify(reply.body)),
  };
  return response;
}

/**
 * Answers by route, in the order scripted. A route without a script stays unanswered (the
 * `/auth/me` of a stored session, as if offline).
 */
export function scriptedFetch(baseUrl: string) {
  const scripts = new Map<string, Reply[]>();
  const calls: FetchCall[] = [];
  const fetch: FetchLike = (url, init) =>
    new Promise((resolve, reject) => {
      const route = `${init.method} ${url.slice(baseUrl.length)}`;
      const call: FetchCall = {
        route,
        url,
        init,
        answer(reply) {
          openCalls.delete(call);
          if (reply === "network") {
            reject(new TypeError("Network request failed"));
          } else {
            resolve(toResponse(reply));
          }
        },
      };
      calls.push(call);
      openCalls.add(call);
      const reply = scripts.get(route)?.shift();
      if (reply !== undefined && reply !== "hold") {
        call.answer(reply);
      }
    });
  return {
    fetch,
    calls,
    /** Queues the answers of the next calls to the route. */
    script(route: string, ...replies: Reply[]) {
      scripts.set(route, [...(scripts.get(route) ?? []), ...replies]);
    },
    callsTo: (route: string) => calls.filter((call) => call.route === route),
  };
}

function memorySession(initial: StoredSession | null) {
  let session = initial;
  const storage: SessionStorage & { failWrite: boolean; failClear: number } = {
    failWrite: false,
    failClear: 0,
    read: async () => session,
    write: async (next) => {
      if (storage.failWrite) {
        throw new Error("disk full");
      }
      session = next;
    },
    clear: async () => {
      if (storage.failClear > 0) {
        storage.failClear -= 1;
        throw new Error("locked");
      }
      session = null;
    },
  };
  return { storage, current: () => session };
}

function memoryOwner(initial: string | null) {
  let owner = initial;
  const storage: AccountOwnerStorage = {
    read: async () => owner,
    write: async (id) => {
      owner = id;
    },
    clear: async () => {
      owner = null;
    },
  };
  return { storage, current: () => owner };
}

const BASE_URL = "http://localhost:3000";

/** A real session store over memory storage, scripted fetch, fake cleaners and no install marker. */
export function createTestStore(options: { session?: StoredSession | null } = {}) {
  const initial = options.session ?? null;
  const session = memorySession(initial);
  const owner = memoryOwner(initial?.user.id ?? null);
  const http = scriptedFetch(BASE_URL);
  const cleaners: LocalDataCleaner[] = [
    { name: "session", scope: "credential", clear: () => session.storage.clear() },
    { name: "account-owner", scope: "account", clear: () => owner.storage.clear() },
  ];
  const store: SessionStore = createSessionStore({
    storage: session.storage,
    accountOwner: owner.storage,
    cleaners,
    fetch: http.fetch,
    baseUrl: BASE_URL,
    installMarker: { clearIfReinstalled: async () => {} },
  });
  return { store, session, owner, http };
}

/** Lets timers up to `ms` fire and every promise they release settle, inside `act`. */
export async function advance(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

export const flush = (): Promise<void> => advance(0);

/** Runs a store call from outside the UI (another tab, a 401) inside `act`, then settles. */
export async function fromOutside<T>(action: () => Promise<T>): Promise<T> {
  let result: T | undefined;
  await act(async () => {
    result = await action();
  });
  await flush();
  return result as T;
}

/** Renders the app routes at `initialUrl`, with the store already hydrated (no splash wait). */
export async function renderWithAuth(
  store: SessionStore,
  options: {
    initialUrl?: string;
    /** Extra test-only routes, e.g. `{ "(app)/probe": Probe }`. */
    routes?: Record<string, () => ReactElement | null>;
  } = {},
): Promise<RenderRouterResult> {
  await store.hydrate();
  const result = await renderRouter(
    {
      appDir: "src/app",
      overrides: { _layout: () => <AppRoot store={store} />, ...options.routes },
    },
    { initialUrl: options.initialUrl ?? "/" },
  );
  await flush();
  return result;
}

afterEach(() => {
  // Unanswered requests would keep the client's 15 s timer alive.
  for (const call of [...openCalls]) {
    call.answer("network");
  }
  jest.useRealTimers();
});
