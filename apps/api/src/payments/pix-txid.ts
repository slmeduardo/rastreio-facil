/** The `txid` contract of the Brazilian Central Bank. */
export const PIX_TXID_PATTERN = /^[a-zA-Z0-9]{26,35}$/;

/** The `txid` of a charge: its uuid without hyphens (32 characters). */
export function pixTxid(chargeId: string): string {
  return chargeId.replaceAll("-", "");
}
