import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import {
  createDeviceHeadersProvider,
  type DeviceHeadersProvider,
  INSTALLATION_ID_KEY,
  type InstallationIdStorage,
} from "./device-headers-core";

export type { DeviceHeadersProvider, InstallationIdStorage } from "./device-headers-core";
export { createDeviceHeadersProvider, INSTALLATION_ID_KEY } from "./device-headers-core";

// Readable with the screen locked (background requests of part 26); never restored on another
// device from a backup. On iOS the Keychain survives an uninstall, so the id may survive a
// reinstall; Android's Keystore-backed item is deleted with the app.
const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

const secureStorage: InstallationIdStorage = {
  async read() {
    try {
      return await SecureStore.getItemAsync(INSTALLATION_ID_KEY, STORE_OPTIONS);
    } catch {
      // Invalidated Keystore or restored backup: a new id is generated and stored again.
      return null;
    }
  },
  async write(id) {
    try {
      await SecureStore.setItemAsync(INSTALLATION_ID_KEY, id, STORE_OPTIONS);
    } catch {
      // The id still works in memory for this session; the next open tries again.
    }
  },
};

const provider: DeviceHeadersProvider = createDeviceHeadersProvider(secureStorage, {
  platform: Platform.OS,
  appVersion: Constants.expoConfig?.version ?? "unknown",
  osVersion: String(Platform.Version ?? "unknown"),
});

export const getInstallationId: DeviceHeadersProvider["getInstallationId"] =
  provider.getInstallationId;
export const deviceHeaders: DeviceHeadersProvider["deviceHeaders"] = provider.deviceHeaders;
