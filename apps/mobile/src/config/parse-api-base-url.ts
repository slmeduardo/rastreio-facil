/**
 * Validates `EXPO_PUBLIC_API_URL`. Pure (no React Native import): `app.config.ts` runs it in Node at
 * build time, and the app runs it when the bundle loads.
 *
 * Only an origin is accepted (no path, no trailing `/`), the same rule as the API's `APP_URL`.
 * Outside dev the scheme must be `https:` (rule 12: encrypted in transit).
 */
export function parseApiBaseUrl(raw: string | undefined, options: { isDev: boolean }): string {
  const invalid = new Error("EXPO_PUBLIC_API_URL must be an origin like http://localhost:3000");
  if (raw === undefined || raw === "") {
    throw invalid;
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw invalid;
  }
  if (url.origin !== raw) {
    throw invalid;
  }
  const allowed = options.isDev ? ["http:", "https:"] : ["https:"];
  if (!allowed.includes(url.protocol)) {
    throw invalid;
  }
  return raw;
}
