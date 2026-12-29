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
  /** Driver reward, paid whenever the load arrives (sections 4.4 and 8; ADR 0050): R$ 7,00. */
  DRIVER_REWARD_CENTS: 700,
  /** Platform share on a successful load: R$ 8,00. */
  PLATFORM_SHARE_CENTS: 800,
  /** Reserve fund set aside from the platform share for each completed load (ADR 0038): R$ 0,80. */
  RESERVE_FUND_CENTS_PER_LOAD: 80,
  /** Reserve fund cap (ADR 0038, Part 27): R$ 2.000,00. */
  RESERVE_FUND_CAP_CENTS: 200000,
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
  /** Longest tracking without a receipt or the shipper's confirmation (section 6.4) [A CONFIRMAR]. */
  TRACKING_MAX_HOURS: 96,
  /** Extra wait for a receipt taken within that maximum and uploaded later [A CONFIRMAR]. */
  UNPROVEN_SYNC_HOURS: 96,
  /** Raw tracking points are deleted this long after the load ends (section 6.3). */
  POINTS_RETENTION_DAYS: 90,
  /** Receipt photos are deleted this long after the load ends (rule 13). */
  RECEIPT_PHOTO_RETENTION_DAYS: 90,
  /** Devices not seen for this long are deleted (part 17; same as GPS points). */
  DEVICE_RETENTION_DAYS: 90,
  /** At most this many installations seen in the last 90 days per account (part 17). */
  DEVICE_MAX_PER_ACCOUNT: 10,
  /** Pix payment validity (section 4.2). */
  PIX_VALID_MINUTES: 30,
  /** Safety period between the conclusion and the withdrawal (section 4.4) [A CONFIRMAR]. */
  REWARD_HOLD_HOURS: 168,
  /** How long a reward under review waits without a decision before releasing (Part 27). */
  REWARD_REVIEW_HOURS: 168,
  /** Max amount of one reserve payout request (Part 28): R$ 100,00. */
  RESERVE_PAYOUT_MAX_CENTS: 10000,
  /** Wait before the author executes a money request when only one superadmin is active (Part 28). */
  MONEY_REQUEST_SINGLE_ADMIN_WAIT_HOURS: 24,
  /** Days without a decision after which a money request expires (Part 28). */
  MONEY_REQUEST_EXPIRY_DAYS: 7,
  /** Max days after the load ended to correct an unproven delivery (Part 28). */
  OUTCOME_CORRECTION_MAX_DAYS: 90,
  /** Max length of the driver-facing message of a reward hold decision (Part 28). */
  MONEY_REQUEST_DRIVER_MESSAGE_MAX_LENGTH: 300,
  /** Smallest withdrawal (section 4.5; decision 0049): R$ 7,00. */
  MIN_WITHDRAWAL_CENTS: 700,
  /** Withdrawal Pix fee paid by the platform; the driver gets the full amount (section 4.5; Part 27). */
  WITHDRAWAL_FEE_CENTS: 0,
  /** No withdrawal for this long after a Pix key or password change (section 11) [A CONFIRMAR]. */
  WITHDRAWAL_BLOCK_HOURS: 24,
  /** Fraud signals (part 09, rule 4.2 and section 11): thresholds of the daily task. */
  FRAUD_FAST_RECEIPT_MINUTES: 10,
  FRAUD_SHORT_TRIP_PERCENT: 20,
  FRAUD_MOCKED_POINTS_PERCENT: 20,
  FRAUD_REPEATED_PAIR_LOADS: 5,
  FRAUD_REPEATED_PAIR_DAYS: 30,
  FRAUD_RELEASES: 3,
  FRAUD_RELEASES_DAYS: 7,
  FRAUD_SHARED_DEVICE_ACCOUNTS: 3,
  FRAUD_SHARED_DEVICE_DAYS: 30,
} as const;
