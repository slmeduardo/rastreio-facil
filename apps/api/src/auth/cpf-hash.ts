import { createHmac } from "node:crypto";

/**
 * `HMAC-SHA256(secret, "cpf\0" + cpf)` in lowercase hex, the same pattern as `throttleKeyHash`
 * with its own domain separator. `banned_cpfs` never stores a CPF in clear: without the secret the
 * 11 digits cannot be recovered. Reuses `THROTTLE_KEY_SECRET` (documented in auth.md).
 */
export function cpfHash(secret: string, cpf: string): string {
  return createHmac("sha256", secret).update(`cpf\0${cpf}`).digest("hex");
}
