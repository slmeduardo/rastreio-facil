import { DEVICE_HEADERS, deviceVersionSchema, installationIdSchema } from "@rastreio/shared";
import {
  createDeviceHeadersProvider,
  deviceHeaders,
  INSTALLATION_ID_KEY,
  type InstallationIdStorage,
} from "./device-headers";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "1.2.3" } },
}));

const INFO = { platform: "web", appVersion: "1.2.3", osVersion: "web" };

function browserStorage(initial: string | null = null): {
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

describe("device headers on the web (AC-17.5)", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("AC-17.5 sends the four headers with the web platform and keeps the same id across two openings", async () => {
    const { store, storage } = browserStorage();
    const headers = await createDeviceHeadersProvider(storage, INFO).deviceHeaders();

    expect(Object.keys(headers).sort()).toEqual(Object.values(DEVICE_HEADERS).sort());
    expect(headers[DEVICE_HEADERS.platform]).toBe("web");
    expect(headers[DEVICE_HEADERS.appVersion]).toBe("1.2.3");
    expect(headers[DEVICE_HEADERS.osVersion]).toBe("web");
    expect(installationIdSchema.safeParse(headers[DEVICE_HEADERS.installationId]).success).toBe(
      true,
    );
    expect(store.get(INSTALLATION_ID_KEY)).toBe(headers[DEVICE_HEADERS.installationId]);

    const reopened = await createDeviceHeadersProvider(storage, INFO).deviceHeaders();
    expect(reopened).toEqual(headers);
  });

  it("AC-17.5 the web provider stores the id in localStorage and replaces an invalid value", async () => {
    const headers = await deviceHeaders();
    expect(headers[DEVICE_HEADERS.platform]).toBe("web");
    expect(Object.keys(headers).sort()).toEqual(Object.values(DEVICE_HEADERS).sort());
    expect(headers[DEVICE_HEADERS.appVersion]).toBe("1.2.3");
    expect(deviceVersionSchema.safeParse(headers[DEVICE_HEADERS.osVersion]).success).toBe(true);
    expect(installationIdSchema.safeParse(headers[DEVICE_HEADERS.installationId]).success).toBe(
      true,
    );
    expect(window.localStorage.getItem(INSTALLATION_ID_KEY)).toBe(
      headers[DEVICE_HEADERS.installationId],
    );

    const invalid = browserStorage("not-a-uuid");
    const replaced = await createDeviceHeadersProvider(invalid.storage, INFO).deviceHeaders();
    expect(replaced[DEVICE_HEADERS.installationId]).not.toBe("not-a-uuid");
    expect(installationIdSchema.safeParse(replaced[DEVICE_HEADERS.installationId]).success).toBe(
      true,
    );
  });
});
