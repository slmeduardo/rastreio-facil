import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes in base64url: always 43 characters. */
const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Opaque session tokens, also used for the `email_tokens` (password reset and email verification).
 * The raw token only exists in the response or the email and in the client; the database keeps
 * `sha256(token)` in lowercase hex (checks `sessions_token_hash_format` and
 * `email_tokens_token_hash_format`).
 */
export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, tokenHash: hashSessionToken(token) };
}

export function isWellFormedToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

/** SHA-256 is enough: the token has 256 random bits, so there is no dictionary to try. */
export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
