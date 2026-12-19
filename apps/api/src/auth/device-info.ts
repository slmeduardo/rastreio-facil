import {
  type AppPlatform,
  appPlatformSchema,
  DEVICE_HEADERS,
  deviceVersionSchema,
  installationIdSchema,
} from "@rastreio/shared";

/** Valid device headers of one request; the installation id is always present. */
export interface DeviceInfo {
  installationId: string;
  platform: AppPlatform | null;
  appVersion: string | null;
  osVersion: string | null;
}

type RequestHeaders = Record<string, string | string[] | undefined>;

function headerValue(headers: RequestHeaders, name: string): string | undefined {
  const direct = headers[name];
  if (direct !== undefined) return typeof direct === "string" ? direct : undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return typeof value === "string" ? value : undefined;
  }
  return undefined;
}

/**
 * Reads the four optional device headers (part 17). An absent or badly formatted header is ignored
 * (old app versions keep working): a missing/invalid installation id means no device to record,
 * while an invalid platform or version is stored as null and never rejects the request.
 */
export function readDeviceInfo(headers: RequestHeaders): DeviceInfo | null {
  const rawId = headerValue(headers, DEVICE_HEADERS.installationId);
  if (rawId === undefined) return null;
  const installationId = installationIdSchema.safeParse(rawId);
  if (!installationId.success) return null;

  const platform = appPlatformSchema.safeParse(headerValue(headers, DEVICE_HEADERS.platform));
  const appVersion = deviceVersionSchema.safeParse(headerValue(headers, DEVICE_HEADERS.appVersion));
  const osVersion = deviceVersionSchema.safeParse(headerValue(headers, DEVICE_HEADERS.osVersion));
  return {
    installationId: installationId.data.toLowerCase(),
    platform: platform.success ? platform.data : null,
    appVersion: appVersion.success ? appVersion.data : null,
    osVersion: osVersion.success ? osVersion.data : null,
  };
}
