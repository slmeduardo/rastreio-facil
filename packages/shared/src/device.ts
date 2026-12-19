import { z } from "zod";

/** Header names sent by the app on every request (part 17; all optional on the API). */
export const DEVICE_HEADERS = {
  installationId: "x-installation-id",
  platform: "x-app-platform",
  appVersion: "x-app-version",
  osVersion: "x-os-version",
} as const;

/** Same list as DEVICE_PLATFORMS in apps/api/src/db/schema.ts. */
export const APP_PLATFORMS = ["ios", "android", "web"] as const;
export const appPlatformSchema = z.enum(APP_PLATFORMS);
export type AppPlatform = z.infer<typeof appPlatformSchema>;

/** App and OS versions: up to 32 characters of `[0-9A-Za-z.+-]` (same as the DB checks). */
export const DEVICE_VERSION_PATTERN = /^[0-9A-Za-z.+-]{1,32}$/;
export const DEVICE_VERSION_MAX_LENGTH = 32;
export const deviceVersionSchema = z.string().regex(DEVICE_VERSION_PATTERN);

/** UUID v4, the installation id generated on the first open (same format as the DB uuid). */
export const INSTALLATION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const installationIdSchema = z.string().regex(INSTALLATION_ID_PATTERN);

/** UUID v4 for the installation id: crypto.getRandomValues when available, else Math.random. */
export function newInstallationId(): string {
  const cryptoLike = (
    globalThis as {
      crypto?: { getRandomValues?: (this: unknown, array: Uint8Array) => unknown };
    }
  ).crypto;
  const getRandomValues = cryptoLike?.getRandomValues;
  if (typeof getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    getRandomValues.call(cryptoLike, bytes);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (slot) => {
    const random = Math.floor(Math.random() * 16);
    return (slot === "x" ? random : (random % 4) + 8).toString(16);
  });
}
