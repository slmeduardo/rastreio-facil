/**
 * Business constants from docs/product/business-rules.md.
 * Money is always stored as integer cents to avoid floating point errors.
 *
 * Prices here are DEFAULTS for new loads. Each load must persist its own
 * price/reward/share at creation time, so changing these never alters old loads.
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
  /** Optional load name (section 5.1). */
  LOAD_NAME_MAX_LENGTH: 60,
  /** Silence that shows "Aguardando sinal" or "Parado desde" (section 6.2). */
  SIGNAL_QUIET_MINUTES: 15,
  /** Load code: length and validity (section 5.2). */
  CODE_LENGTH: 12,
  CODE_VALID_DAYS: 30,
  /** A linked load that never starts tracking releases its driver (rule 5.6) `[A CONFIRMAR]`. */
  LINKED_MAX_DAYS: 7,
  /** How long a load closed by the shipper waits for the driver's phone to sync (plan 0030b). */
  SYNC_DEADLINE_HOURS: 96,
  /** Longest tracking without a receipt or the shipper's confirmation (section 6.4) [A CONFIRMAR]. */
  TRACKING_MAX_HOURS: 96,
  /** Extra wait for a receipt taken within that maximum and uploaded later [A CONFIRMAR]. */
  UNPROVEN_SYNC_HOURS: 96,
  /** Raw tracking points are deleted this long after the load ends (section 6.3). */
  POINTS_RETENTION_DAYS: 90,
  /** Pix payment validity (section 4.2). */
  PIX_VALID_MINUTES: 30,
  /** Safety period between the conclusion and the withdrawal (section 4.4) [A CONFIRMAR]. */
  REWARD_HOLD_HOURS: 168,
  /** Smallest withdrawal (section 4.5; decision 0049): R$ 7,00. */
  MIN_WITHDRAWAL_CENTS: 700,
  /** No withdrawal for this long after a Pix key or password change (section 11) [A CONFIRMAR]. */
  WITHDRAWAL_BLOCK_HOURS: 24,
} as const;
