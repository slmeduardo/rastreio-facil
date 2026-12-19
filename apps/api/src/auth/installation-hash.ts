import { createHmac } from "node:crypto";

/**
 * `HMAC-SHA256(secret, "installation\0" + installationId)` in lowercase hex. Fraud flags keep only
 * this hash (and the 8-character short id), never the full installation id.
 */
export function installationHash(secret: string, installationId: string): string {
  return createHmac("sha256", secret).update(`installation\0${installationId}`).digest("hex");
}
