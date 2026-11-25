/**
 * Business constants from REGRAS_DE_NEGOCIO.md.
 * Money is always stored as integer cents to avoid floating point errors.
 */
export const RULES = {
  /** Price of one load: R$ 15,00 (section 4.1). */
  LOAD_PRICE_CENTS: 1500,
  /** Driver reward, paid only when the load is completed with quality: R$ 7,00. */
  DRIVER_REWARD_CENTS: 700,
  /** Platform share on a successful load: R$ 8,00. */
  PLATFORM_SHARE_CENTS: 800,
  /** Minimum tracking coverage to count as "completed with quality" (section 7). */
  MIN_COVERAGE_PERCENT: 70,
  /** Radius that arms automatic tracking around the pickup point (section 6.1). */
  PICKUP_GEOFENCE_METERS: 500,
  /** Max distance from destination to accept the delivery receipt photo (section 6.4). */
  RECEIPT_MAX_DISTANCE_METERS: 2000,
  /** Load code: length and validity (section 5.2). */
  CODE_LENGTH: 12,
  CODE_VALID_DAYS: 30,
  /** Pix payment validity (section 4.2). */
  PIX_VALID_MINUTES: 30,
} as const;

// Sanity check at module load: the R$ 15 must always split exactly (principle 2).
if (RULES.DRIVER_REWARD_CENTS + RULES.PLATFORM_SHARE_CENTS !== RULES.LOAD_PRICE_CENTS) {
  throw new Error("Invalid rules: reward + platform share must equal the load price");
}
