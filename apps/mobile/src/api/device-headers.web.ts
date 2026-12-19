import Constants from "expo-constants";
import {
  createDeviceHeadersProvider,
  type DeviceHeadersProvider,
  INSTALLATION_ID_KEY,
  type InstallationIdStorage,
} from "./device-headers-core";

export type { DeviceHeadersProvider, InstallationIdStorage } from "./device-headers-core";
export { createDeviceHeadersProvider, INSTALLATION_ID_KEY } from "./device-headers-core";

const webStorage: InstallationIdStorage = {
  async read() {
    try {
      return localStorage.getItem(INSTALLATION_ID_KEY);
    } catch {
      // Private mode, quota or blocked storage: same as the native read that throws.
      return null;
    }
  },
  async write(id) {
    try {
      localStorage.setItem(INSTALLATION_ID_KEY, id);
    } catch {
      // The id still works in memory for this tab; the next open tries again.
    }
  },
};

function browserOsVersion(): string {
  if (typeof navigator === "undefined") return "unknown";
  const match = /(?:Mac OS X|Windows NT|Android|iPhone OS|CPU OS)[ /]([0-9._]+)/.exec(
    navigator.userAgent,
  );
  return match?.[1]?.replaceAll("_", ".") ?? navigator.platform;
}

const provider: DeviceHeadersProvider = createDeviceHeadersProvider(webStorage, {
  platform: "web",
  appVersion: Constants.expoConfig?.version ?? "unknown",
  osVersion: browserOsVersion(),
});

export const getInstallationId: DeviceHeadersProvider["getInstallationId"] =
  provider.getInstallationId;
export const deviceHeaders: DeviceHeadersProvider["deviceHeaders"] = provider.deviceHeaders;
