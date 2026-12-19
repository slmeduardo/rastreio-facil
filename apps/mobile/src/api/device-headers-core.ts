import {
  DEVICE_HEADERS,
  deviceVersionSchema,
  installationIdSchema,
  newInstallationId,
} from "@rastreio/shared";

export const INSTALLATION_ID_KEY = "rastreio.installation-id";

/** How the installation id is read and written: secure storage on the phone, browser storage on the web. */
export interface InstallationIdStorage {
  read(): Promise<string | null>;
  write(id: string): Promise<void>;
}

interface DeviceHeaderInfo {
  platform: string | null;
  appVersion: string;
  osVersion: string;
}

export interface DeviceHeadersProvider {
  /**
   * The installation id created once on the first open and reused on later opens; on iOS the
   * Keychain may keep it across a reinstall (on Android and the web a reinstall creates a new one).
   */
  getInstallationId(): Promise<string>;
  /** The four device headers sent on every request (part 17). Never throws. */
  deviceHeaders(): Promise<Record<string, string>>;
}

function normalizeVersion(raw: string): string {
  const parsed = deviceVersionSchema.safeParse(raw);
  return parsed.success ? parsed.data : "unknown";
}

/**
 * Creates the provider of one app launch over a storage: a fresh provider (another opening) reads
 * the same stored id, and a missing or invalid id is replaced once and persisted.
 */
export function createDeviceHeadersProvider(
  storage: InstallationIdStorage,
  info: DeviceHeaderInfo,
): DeviceHeadersProvider {
  let cached: string | null = null;
  let pending: Promise<string> | null = null;

  async function loadOrCreate(): Promise<string> {
    let raw: string | null = null;
    try {
      raw = await storage.read();
    } catch {
      raw = null;
    }
    if (raw !== null) {
      const parsed = installationIdSchema.safeParse(raw);
      if (parsed.success) return parsed.data.toLowerCase();
    }
    const generated = newInstallationId();
    try {
      await storage.write(generated);
    } catch {
      // The id still works in memory for this session; the next open tries again.
    }
    return generated;
  }

  function getInstallationId(): Promise<string> {
    if (cached !== null) return Promise.resolve(cached);
    pending ??= loadOrCreate().then((id) => {
      cached = id;
      pending = null;
      return id;
    });
    return pending;
  }

  async function deviceHeaders(): Promise<Record<string, string>> {
    const installationId = await getInstallationId();
    const headers: Record<string, string> = {
      [DEVICE_HEADERS.installationId]: installationId,
      [DEVICE_HEADERS.appVersion]: normalizeVersion(info.appVersion),
      [DEVICE_HEADERS.osVersion]: normalizeVersion(info.osVersion),
    };
    const platform = appPlatform(info.platform);
    if (platform !== null) headers[DEVICE_HEADERS.platform] = platform;
    return headers;
  }

  return { getInstallationId, deviceHeaders };
}

function appPlatform(raw: string | null): string | null {
  return raw === "ios" || raw === "android" || raw === "web" ? raw : null;
}
