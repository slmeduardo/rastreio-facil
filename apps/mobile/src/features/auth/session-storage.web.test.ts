import { waitFor } from "@testing-library/react-native";
import type { StoredSession } from "./session-format";
import { createWebSessionStorage } from "./session-storage.web";

// Project `web` (jsdom): the real browser storage of the test window.

const SESSION: StoredSession = {
  token: "A".repeat(43),
  user: {
    id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
    name: null,
    email: "ana@example.com",
    role: "driver",
    emailVerified: false,
    notifyByEmail: true,
  },
};

/**
 * jsdom queues the `storage` event of a change with a 0 ms timer of Node itself (not the window's,
 * so fake timers never fire it): wait past it. Only before asserting an absence, and only after a
 * presence was awaited by condition.
 */
const afterStorageEvents = () => new Promise((resolve) => setTimeout(resolve, 10));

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

/** The `key` of a `storage` event of any window (an iframe has its own `StorageEvent` class). */
function storageKey(event: Event): string | null | undefined {
  if (!("key" in event)) {
    return undefined;
  }
  return typeof event.key === "string" || event.key === null ? event.key : undefined;
}

beforeEach(() => {
  jest.useRealTimers();
  window.localStorage.clear();
});

afterEach(() => {
  for (const frame of frames.splice(0)) {
    frame.remove();
  }
});

describe("web session storage", () => {
  it("writes, reads and clears", async () => {
    const { session } = createWebSessionStorage(() => window.localStorage);
    await session.write(SESSION);
    await expect(session.read()).resolves.toEqual(SESSION);
    await session.clear();
    expect(window.localStorage.length).toBe(0);
    await expect(session.read()).resolves.toBeNull();
  });

  it("rejects a session outside the format without writing", async () => {
    const { session } = createWebSessionStorage(() => window.localStorage);
    await expect(session.write({ ...SESSION, token: "short" })).rejects.toThrow();
    expect(window.localStorage.length).toBe(0);
  });

  it("reads a corrupted item as null and removes it", async () => {
    window.localStorage.setItem("rastreio.session", "{not json");
    const { session } = createWebSessionStorage(() => window.localStorage);
    await expect(session.read()).resolves.toBeNull();
    expect(window.localStorage.getItem("rastreio.session")).toBeNull();
  });

  it("reads a getItem that throws as null", async () => {
    const { session } = createWebSessionStorage(() => ({
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {},
      removeItem: () => {},
    }));
    await expect(session.read()).resolves.toBeNull();
  });

  it("a write or clear of this tab does not fire `storage` on its own window (only other tabs hear it)", async () => {
    const heard = jest.fn();
    const heardByOther: (string | null)[] = [];
    otherTabWindow().addEventListener("storage", (event) => {
      heardByOther.push(storageKey(event) ?? "not a storage event");
    });
    window.addEventListener("storage", heard);
    try {
      const { session, owner } = createWebSessionStorage(() => window.localStorage);
      await owner.write(SESSION.user.id);
      await session.write(SESSION);
      await session.clear();
      await owner.clear();
      // Positive control first: the other window hears every change, in the same jsdom loop that
      // would have reached this one (key null: the clear of the beforeEach, if anything was left).
      await waitFor(() =>
        expect(heardByOther.filter((key) => key !== null)).toEqual([
          "rastreio.account-owner",
          "rastreio.session",
          "rastreio.session",
          "rastreio.account-owner",
        ]),
      );
      await afterStorageEvents();
      expect(heard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("storage", heard);
    }
  });
});
