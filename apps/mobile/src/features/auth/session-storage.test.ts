import * as SecureStore from "expo-secure-store";
import { createInstallMarker, INSTALL_MARKER_KEY, type KeyValueLike } from "./install-marker";
import type { StoredSession } from "./session-format";
import { accountOwner, deviceSession } from "./session-storage";

jest.mock("expo-secure-store", () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const secure = jest.mocked(SecureStore);
const OPTIONS = { keychainAccessible: 42 };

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

beforeEach(() => {
  jest.resetAllMocks();
  secure.setItemAsync.mockResolvedValue(undefined);
  secure.deleteItemAsync.mockResolvedValue(undefined);
});

describe("native session storage", () => {
  it("writes with AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY", async () => {
    await deviceSession.write(SESSION);
    expect(secure.setItemAsync).toHaveBeenCalledWith(
      "rastreio.session",
      JSON.stringify(SESSION),
      OPTIONS,
    );
  });

  it("rejects a token outside the format without writing", async () => {
    await expect(deviceSession.write({ ...SESSION, token: "short" })).rejects.toThrow();
    expect(secure.setItemAsync).not.toHaveBeenCalled();
  });

  it("reads a valid session", async () => {
    secure.getItemAsync.mockResolvedValue(JSON.stringify(SESSION));
    await expect(deviceSession.read()).resolves.toEqual(SESSION);
    expect(secure.deleteItemAsync).not.toHaveBeenCalled();
  });

  it.each([
    ["corrupted", "{not json"],
    ["outside the schema", JSON.stringify({ ...SESSION, token: "x".repeat(44) })],
  ])("reads a %s item as null and deletes it", async (_label, raw) => {
    secure.getItemAsync.mockResolvedValue(raw);
    await expect(deviceSession.read()).resolves.toBeNull();
    expect(secure.deleteItemAsync).toHaveBeenCalledWith("rastreio.session", OPTIONS);
  });

  it("reads a getItemAsync that rejects as null and deletes the item", async () => {
    secure.getItemAsync.mockRejectedValue(new Error("keystore invalidated"));
    secure.deleteItemAsync.mockRejectedValue(new Error("still broken"));
    await expect(deviceSession.read()).resolves.toBeNull();
    expect(secure.deleteItemAsync).toHaveBeenCalledWith("rastreio.session", OPTIONS);
  });

  it("clears", async () => {
    await deviceSession.clear();
    expect(secure.deleteItemAsync).toHaveBeenCalledWith("rastreio.session", OPTIONS);
  });

  it("keeps only the account owner id", async () => {
    await accountOwner.write(SESSION.user.id);
    expect(secure.setItemAsync).toHaveBeenCalledWith(
      "rastreio.account-owner",
      SESSION.user.id,
      OPTIONS,
    );
    await expect(accountOwner.write("ana@example.com")).rejects.toThrow();
  });
});

describe("install marker", () => {
  function fakeKv(initial: string | null | Error) {
    const order: string[] = [];
    const kv: KeyValueLike = {
      getItemAsync: () => {
        order.push("marker read");
        return initial instanceof Error ? Promise.reject(initial) : Promise.resolve(initial);
      },
      setItemAsync: (key, value) => {
        order.push(`marker write ${key}=${value}`);
        return Promise.resolve();
      },
    };
    return { kv, order };
  }

  it("absent: clears the secure data, then writes the marker, before the session is read", async () => {
    const { kv, order } = fakeKv(null);
    secure.getItemAsync.mockImplementation(async () => {
      order.push("session read");
      return JSON.stringify(SESSION);
    });
    await createInstallMarker(kv).clearIfReinstalled(async () => {
      order.push("clear");
      await deviceSession.clear();
    });
    await deviceSession.read();
    expect(order).toEqual([
      "marker read",
      "clear",
      `marker write ${INSTALL_MARKER_KEY}=1`,
      "session read",
    ]);
    expect(secure.deleteItemAsync).toHaveBeenCalledWith("rastreio.session", OPTIONS);
  });

  it("present: nothing is cleared and the session is read", async () => {
    const { kv } = fakeKv("1");
    const clear = jest.fn(() => Promise.resolve());
    secure.getItemAsync.mockResolvedValue(JSON.stringify(SESSION));
    await createInstallMarker(kv).clearIfReinstalled(clear);
    expect(clear).not.toHaveBeenCalled();
    await expect(deviceSession.read()).resolves.toEqual(SESSION);
  });

  it("marker read that fails: nothing is cleared and the session is read", async () => {
    const { kv, order } = fakeKv(new Error("sqlite"));
    const clear = jest.fn(() => Promise.resolve());
    secure.getItemAsync.mockResolvedValue(JSON.stringify(SESSION));
    await expect(createInstallMarker(kv).clearIfReinstalled(clear)).resolves.toBeUndefined();
    expect(clear).not.toHaveBeenCalled();
    expect(order).toEqual(["marker read"]);
    await expect(deviceSession.read()).resolves.toEqual(SESSION);
  });
});
