import { createHmac, randomBytes } from "node:crypto";

/**
 * `HMAC-SHA256(secret, "cpf\0" + cpf)` in lowercase hex, the same pattern as `throttleKeyHash`
 * with its own domain separator. `banned_cpfs` never stores a CPF in clear: without the secret the
 * 11 digits cannot be recovered. Uses its own `CPF_HASH_SECRET` (documented in auth.md), so
 * rotating the attempt-counter secret does not invalidate the stored hashes.
 */
export function cpfHash(secret: string, cpf: string): string {
  return createHmac("sha256", secret).update(`cpf\0${cpf}`).digest("hex");
}

let processSecret: string | undefined;

/**
 * The HMAC key of `banned_cpfs`. Production always configures it (env.ts refuses to boot without
 * it). Elsewhere, a missing value becomes one random secret per process, with a single warning,
 * mirroring `THROTTLE_KEY_SECRET`; set `CPF_HASH_SECRET` locally to keep banned CPFs matching
 * across restarts.
 */
export function resolveCpfHashSecret(
  configured: string | undefined,
  warn: (message: string) => void,
): string {
  if (configured !== undefined) return configured;
  if (processSecret === undefined) {
    processSecret = randomBytes(32).toString("base64");
    warn(
      "CPF_HASH_SECRET is not set: using a random secret for this process (banned CPF hashes only match this process). Production requires it.",
    );
  }
  return processSecret;
}
