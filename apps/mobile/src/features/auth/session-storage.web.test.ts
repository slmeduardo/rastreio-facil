import type { StoredSession } from "./session-format";
import { createWebSessionStorage } from "./session-storage.web";

// Project `web` (jsdom): the real browser storage of the test window.

const SESSION: StoredSession = {
  token: "A".repeat(43),
  user: {
    id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
    email: "ana@example.com",
    role: "driver",
    emailVerified: false,
  },
};

/** jsdom queues the `storage` event of a change with a 0 ms timer: wait past it. */
const afterStorageEvents = () => new Promise((resolve) => setTimeout(resolve, 10));

beforeEach(() => {
  window.localStorage.clear();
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
    window.addEventListener("storage", heard);
    try {
      const { session, owner } = createWebSessionStorage(() => window.localStorage);
      await owner.write(SESSION.user.id);
      await session.write(SESSION);
      await session.clear();
      await owner.clear();
      await afterStorageEvents();
      expect(heard).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("storage", heard);
    }
  });
});
