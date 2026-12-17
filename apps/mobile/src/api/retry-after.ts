/**
 * Seconds to wait from a `Retry-After` header: an integer of seconds >= 0 (what the API sends, plan
 * 0004 decision 6) or an HTTP date converted with the device clock. Anything else → `null`.
 */
export function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (header === null) {
    return null;
  }
  const value = header.trim();
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  // HTTP dates always start with a weekday name ("Wed, 21 Oct 2015 07:28:00 GMT").
  if (!/^[A-Za-z]{3}, /.test(value)) {
    return null;
  }
  const dateMs = Date.parse(value);
  if (Number.isNaN(dateMs)) {
    return null;
  }
  return Math.max(0, Math.ceil((dateMs - nowMs) / 1000));
}
