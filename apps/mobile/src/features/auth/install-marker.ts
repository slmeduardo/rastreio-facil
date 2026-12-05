import { Storage } from "expo-sqlite/kv-store";

/**
 * The iOS Keychain survives an uninstall, so a reinstall would open signed in to the previous
 * account. The marker lives in the app sandbox (SQLite), which the uninstall removes.
 */
export type InstallMarker = {
  /** Marker absent → `clearSecureData()`, then writes the marker. Never rejects. */
  clearIfReinstalled(clearSecureData: () => Promise<void>): Promise<void>;
};

export const INSTALL_MARKER_KEY = "rastreio.installed";

export type KeyValueLike = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
};

export function createInstallMarker(kv: KeyValueLike): InstallMarker {
  return {
    async clearIfReinstalled(clearSecureData) {
      let marker: string | null;
      try {
        marker = await kv.getItemAsync(INSTALL_MARKER_KEY);
      } catch {
        // Keep the session rather than signing out on every launch over an SQLite error (risk
        // accepted in plan 0009, Em aberto 10).
        return;
      }
      if (marker !== null) {
        return;
      }
      try {
        await clearSecureData();
        await kv.setItemAsync(INSTALL_MARKER_KEY, "1");
      } catch {
        // Without the marker the next launch clears again.
      }
    },
  };
}

export const installMarker: InstallMarker = createInstallMarker(Storage);
