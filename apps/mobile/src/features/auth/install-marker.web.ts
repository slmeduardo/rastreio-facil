import type { InstallMarker } from "./install-marker";

// The browser has no Keychain surviving a reinstall: nothing to do.
export const installMarker: InstallMarker = {
  clearIfReinstalled: async () => {},
};
