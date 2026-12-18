/**
 * Cap of every wait (24 h). The windows of rule 11 go up to 60 min; the cap only protects the
 * `setTimeout` (which fires at once above ~24.8 days) and the text from a huge header.
 */
export const RETRY_AFTER_MAX_SECONDS = 86_400;

/**
 * Seconds to wait from a `Retry-After` header: an integer of seconds >= 0 (what the API sends, plan
 * 0004 decision 6) or an HTTP date converted with the device clock, capped at
 * `RETRY_AFTER_MAX_SECONDS`. Anything else → `null`.
 */
export function parseRetryAfter(header: string | null, nowMs: number): number | null {
  if (header === null) {
    return null;
  }
  const value = header.trim();
  if (/^\d+$/.test(value)) {
    return Math.min(Number(value), RETRY_AFTER_MAX_SECONDS);
  }
  // HTTP dates always start with a weekday name ("Wed, 21 Oct 2015 07:28:00 GMT").
  if (!/^[A-Za-z]{3}, /.test(value)) {
    return null;
  }
  const dateMs = Date.parse(value);
  if (Number.isNaN(dateMs)) {
    return null;
  }
  return Math.min(Math.max(0, Math.ceil((dateMs - nowMs) / 1000)), RETRY_AFTER_MAX_SECONDS);
}

/**
 * The wait in pt-BR, to follow "Tente de novo": "em 12 minutos", "em 1 hora". Rounded up, no
 * countdown; without a header, "daqui a pouco".
 */
export function formatRetryAfter(seconds: number | null): string {
  if (seconds === null) {
    return "daqui a pouco";
  }
  if (seconds <= 60) {
    return "em 1 minuto";
  }
  if (seconds < 3600) {
    return `em ${Math.ceil(seconds / 60)} minutos`;
  }
  const hours = Math.ceil(seconds / 3600);
  return hours === 1 ? "em 1 hora" : `em ${hours} horas`;
}

/**
 * Whole seconds as a countdown `m:ss` ("4:52"), for screens that show the time left. Minutes are
 * not wrapped at 60.
 */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(whole / 60);
  return `${minutes}:${String(whole % 60).padStart(2, "0")}`;
}
