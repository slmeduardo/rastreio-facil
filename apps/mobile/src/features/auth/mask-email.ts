/**
 * "ana@example.com" → "a…@example.com": the first character, "…" and the whole domain (plan 0015).
 * A one-character local part looks the same (the length is not revealed); a text without "@"
 * (never an `AuthUser` email: `emailSchema` requires it) becomes "…".
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) {
    return "…";
  }
  return `${email.slice(0, 1)}…${email.slice(at)}`;
}
