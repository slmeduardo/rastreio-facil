import { createHmac, timingSafeEqual } from "node:crypto";

export const PIX_SIGNATURE_HEADER = "x-pix-signature";
export const PIX_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;
const MAX_SIGNATURES = 5;

/** `t=<unix>,v1=<hex>`, with `HMAC-SHA256(secret, "<t>.<raw body>")`. */
export function signPixWebhook(secret: Buffer, rawBody: Buffer, atSeconds: number): string {
  return `t=${atSeconds},v1=${mac(secret, String(atSeconds), rawBody).toString("hex")}`;
}

/**
 * True when one of the `v1=` signatures matches the exact bytes and `t` is within the tolerance
 * (past or future). Compared with `timingSafeEqual`.
 */
export function verifyPixSignature(
  secret: Buffer,
  rawBody: Buffer,
  header: string | string[] | undefined,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (typeof header !== "string") return false;
  let timestamp: string | undefined;
  const signatures: Buffer[] = [];
  for (const part of header.split(",")) {
    const timeMatch = /^t=(\d{1,12})$/.exec(part);
    const signatureMatch = /^v1=([0-9a-f]{64})$/.exec(part);
    if (timeMatch?.[1] !== undefined && timestamp === undefined) timestamp = timeMatch[1];
    else if (signatureMatch?.[1] !== undefined) {
      signatures.push(Buffer.from(signatureMatch[1], "hex"));
    } else return false;
  }
  if (timestamp === undefined || signatures.length > MAX_SIGNATURES) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > PIX_SIGNATURE_TOLERANCE_SECONDS) return false;
  const expected = mac(secret, timestamp, rawBody);
  return signatures.some((signature) => timingSafeEqual(signature, expected));
}

function mac(secret: Buffer, timestamp: string, rawBody: Buffer): Buffer {
  return createHmac("sha256", secret).update(`${timestamp}.`).update(rawBody).digest();
}
