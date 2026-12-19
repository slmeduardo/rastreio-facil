import { DEVICE_HEADERS, deviceVersionSchema, installationIdSchema } from "@rastreio/shared";
import { createApiClient, type FetchInit } from "./client";
import {
  createDeviceHeadersProvider,
  deviceHeaders,
  getInstallationId,
  INSTALLATION_ID_KEY,
  type InstallationIdStorage,
} from "./device-headers";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.2.3" } },
}));

jest.mock("expo-secure-store", () => {
  const globals = globalThis as { __deviceHeadersSecureStore?: Map<string, string> };
  let store = globals.__deviceHeadersSecureStore;
  if (store === undefined) {
    store = new Map<string, string>();
    globals.__deviceHeadersSecureStore = store;
  }
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42,
    getItemAsync: jest.fn(async (key: string) => store.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    deleteItemAsync: jest.fn(async (key: string) => {
      store.delete(key);
    }),
  };
});

function secureStore(): Map<string, string> {
  const globals = globalThis as { __deviceHeadersSecureStore?: Map<string, string> };
  let store = globals.__deviceHeadersSecureStore;
  if (store === undefined) {
    store = new Map<string, string>();
    globals.__deviceHeadersSecureStore = store;
  }
  return store;
}

function memoryStorage(initial: string | null = null): {
  store: Map<string, string>;
  storage: InstallationIdStorage;
} {
  const store = new Map<string, string>();
  if (initial !== null) store.set(INSTALLATION_ID_KEY, initial);
  return {
    store,
    storage: {
      read: async () => store.get(INSTALLATION_ID_KEY) ?? null,
      write: async (id) => {
        store.set(INSTALLATION_ID_KEY, id);
      },
    },
  };
}

const INFO = { platform: "ios", appVersion: "1.2.3", osVersion: "17.4" };

describe("device headers (AC-17.5)", () => {
  beforeEach(() => {
    secureStore().clear();
  });

  it("AC-17.5 sends the four headers on every request and reuses the same installation id after reopening", async () => {
    const { store, storage } = memoryStorage();
    const firstLaunch = createDeviceHeadersProvider(storage, INFO);
    const headers = await firstLaunch.deviceHeaders();

    expect(Object.keys(headers).sort()).toEqual(Object.values(DEVICE_HEADERS).sort());
    expect(headers[DEVICE_HEADERS.platform]).toBe("ios");
    expect(headers[DEVICE_HEADERS.appVersion]).toBe("1.2.3");
    expect(headers[DEVICE_HEADERS.osVersion]).toBe("17.4");
    expect(installationIdSchema.safeParse(headers[DEVICE_HEADERS.installationId]).success).toBe(
      true,
    );
    expect(store.get(INSTALLATION_ID_KEY)).toBe(headers[DEVICE_HEADERS.installationId]);

    const calls: FetchInit[] = [];
    const client = createApiClient({
      baseUrl: "http://localhost:3000",
      fetch: (_url, init) => {
        calls.push(init);
        return Promise.resolve({
          status: 204,
          headers: { get: () => null },
          text: () => Promise.resolve(""),
        });
      },
      getToken: () => "A".repeat(43),
      onSessionExpired: () => {},
      getDeviceHeaders: firstLaunch.deviceHeaders,
    });
    await client.request({
      method: "POST",
      path: "/auth/login",
      body: {},
      response: null,
      auth: false,
    });
    await client.request({ method: "GET", path: "/auth/me", response: null, auth: true });

    expect(calls[0]?.headers).toMatchObject(headers);
    expect(calls[0]?.headers.Authorization).toBeUndefined();
    expect(calls[1]?.headers).toMatchObject(headers);
    expect(calls[1]?.headers.Authorization).toBe(`Bearer ${"A".repeat(43)}`);

    // The app opened again: a fresh launch over the same storage sends the same id.
    const secondLaunch = createDeviceHeadersProvider(storage, INFO);
    const reopened = await secondLaunch.deviceHeaders();
    expect(reopened).toEqual(headers);
  });

  it("AC-17.5 the app provider reads the stored id, replaces an invalid one and uses SecureStore", async () => {
    const stored = "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e";
    secureStore().set(INSTALLATION_ID_KEY, stored);
    expect(await getInstallationId()).toBe(stored);
    const headers = await deviceHeaders();
    expect(headers[DEVICE_HEADERS.installationId]).toBe(stored);
    expect(Object.keys(headers).sort()).toEqual(Object.values(DEVICE_HEADERS).sort());
    expect(headers[DEVICE_HEADERS.appVersion]).toBe("1.2.3");
    expect(deviceVersionSchema.safeParse(headers[DEVICE_HEADERS.osVersion]).success).toBe(true);

    const invalid = memoryStorage("not-a-uuid");
    const replaced = await createDeviceHeadersProvider(invalid.storage, INFO).deviceHeaders();
    expect(replaced[DEVICE_HEADERS.installationId]).not.toBe("not-a-uuid");
    expect(installationIdSchema.safeParse(replaced[DEVICE_HEADERS.installationId]).success).toBe(
      true,
    );
    expect(invalid.store.get(INSTALLATION_ID_KEY)).toBe(replaced[DEVICE_HEADERS.installationId]);
  });
});
