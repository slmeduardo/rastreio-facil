import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Database schema. Section numbers refer to docs/product/business-rules.md.
 * Column names are camelCase here and snake_case in Postgres (`casing: "snake_case"`).
 * Business invariants that must never break are enforced by the database itself
 * (checks and partial unique indexes), not only by application code.
 *
 * Triggers on `loads` live in drizzle/0001_loads_update_guards.sql; the ones on `users` and
 * `terms_acceptances` in drizzle/0003_accounts_guards.sql; the account deletion guards
 * (`users_deleted_final` and `assert_user_active` on `sessions` and `email_tokens`) in
 * drizzle/0008_account_deletion_guards.sql; the money guards (`pix_charges`, `shipper_credit_*` and
 * the payment checks of `loads`) in drizzle/0010_payments_guards.sql; `loads_expiry_requires_unpaid` in
 * drizzle/0011_loads_expiry_guard.sql; the append-only guards of `pix_payments` and
 * `pix_charge_reversals` in drizzle/0013_pix_webhook_guards.sql; the driver link guards in drizzle/0015_load_code_guards.sql
 * and 0016_load_code_guards_swap.sql; the tracking consent guard in drizzle/0018_tracking_consent_guard.sql; the closing and receipt guards in
 * drizzle/0020_load_closing_guards.sql; the wallet guards (ledger, withdrawals, payout profiles) in
 * drizzle/0022_wallet_guards.sql; the tracking limit guards in drizzle/0026_tracking_limit_guards.sql;
 * the driver trip end guards in drizzle/0028_driver_trip_end.sql; the pay-on-arrival closing guards
 * in drizzle/0031_pay_on_arrival.sql; the receipt photo retention guard in
 * drizzle/0033_receipt_retention.sql; the reserve fund and cash reconciliation guards in
 * drizzle/0034_money_antifraud.sql; the ban and fraud flag guards in
 * drizzle/0035_bans_and_fraud_flags.sql; the support panel audit guard in
 * drizzle/0037_support_admin.sql; the notification outbox and event triggers in
 * drizzle/0040_notifications.sql; the device guards in drizzle/0043_device_info.sql.
 * Device info writes at most 10 installations per account in the last 90 days (part 17).
 * Do not import @rastreio/shared here: db:generate must not depend on its build.
 * Value lists in checks need `.inlineParams()`: drizzle-kit drops bound parameters.
 */

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/**
 * One account has exactly one role, never changed (section 3, `users_role_immutable`).
 * Same list as `userRoleSchema` in @rastreio/shared; the int-spec compares both.
 */
const USER_ROLES = ["shipper", "driver"] as const;

export const users = pgTable(
  "users",
  {
    id: uuid().primaryKey().defaultRandom(),
    /**
     * Account name (rule 3, ADR 0051): driver's first name or company name. Null on accounts created
     * before the column existed; trimmed by `nameSchema` before it reaches here.
     */
    name: text(),
    /** Always lowercase (`users_email_lowercase`), so the plain unique index is case-insensitive. */
    email: text().notNull(),
    passwordHash: text().notNull(),
    role: text({ enum: USER_ROLES }).notNull(),
    /** Login is free; verification is only required to withdraw (section 3). */
    emailVerifiedAt: timestamp({ withTimezone: true }),
    /**
     * Last password change by email link (`now()` in the same UPDATE). The wallet (plan 0030)
     * reads it for the anti-fraud grace period after a change (rule 11).
     */
    passwordChangedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** Set once by the account deletion (plan 0008); the row stays for the FKs, with no personal data. */
    deletedAt: timestamp({ withTimezone: true }),
    /** Set by the ban service (part 09); once set it never changes (`users_ban_immutable`). */
    bannedAt: timestamp({ withTimezone: true }),
    /** Why the account was banned (part 09), 1 to 500 characters; kept after deletion. */
    banReason: text(),
    /** E-mail notifications of load events (part 08); security e-mails are always sent. */
    notifyByEmail: boolean().notNull().default(true),
  },
  (t) => [
    check("users_role_valid", sql`${t.role} in ${USER_ROLES}`.inlineParams()),
    // 60 = NAME_MAX_LENGTH in @rastreio/shared.
    check("users_name_length", sql`${t.name} is null or char_length(${t.name}) between 1 and 60`),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    // Rule 3: a deleted account keeps no account data (`deleted-<id>@invalid`, a hash that never
    // matches, no name, no verification or password change dates).
    check(
      "users_deleted_anonymized",
      sql`${t.deletedAt} is null or (${t.email} = 'deleted-' || ${t.id}::text || '@invalid' and ${t.passwordHash} = '!' and ${t.name} is null and ${t.emailVerifiedAt} is null and ${t.passwordChangedAt} is null)`,
    ),
    check("users_ban_complete", sql`(${t.bannedAt} is null) = (${t.banReason} is null)`),
    check(
      "users_ban_reason_length",
      sql`${t.banReason} is null or char_length(${t.banReason}) between 1 and 500`,
    ),
    uniqueIndex("users_email_unique").on(t.email),
  ],
);

/**
 * CPFs of banned accounts (part 09; rule 11): only the HMAC-SHA256 hash (`auth/cpf-hash.ts`), never
 * the CPF. Append-only; another account cannot set a payout profile or withdraw with this CPF.
 */
export const bannedCpfs = pgTable(
  "banned_cpfs",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Lowercase hex `HMAC-SHA256(secret, "cpf\0" + cpf)`. */
    cpfHash: text().notNull(),
    /** Account banned with this CPF; the row stays after deletion. */
    sourceUserId: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("banned_cpfs_hash_format", sql`${t.cpfHash} ~ '^[0-9a-f]{64}$'`),
    uniqueIndex("banned_cpfs_cpf_hash_unique").on(t.cpfHash),
    index("banned_cpfs_source_user_idx").on(t.sourceUserId),
  ],
);

/** Same list as APP_PLATFORMS in @rastreio/shared (the int-spec compares both). */
const DEVICE_PLATFORMS = ["ios", "android", "web"] as const;

/**
 * One row per account and installation id (part 17): the installation id is a UUID v4 generated by
 * the app on first open (in SecureStore on the phone, localStorage on the web), never a system
 * identifier and never the model or name of the device. Written at signup, login and at most once
 * per hour on authenticated requests; devices not seen for 90 days (and on account deletion) are
 * deleted. `user_devices_user_active` refuses rows pointing to a deleted account.
 */
export const userDevices = pgTable(
  "user_devices",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    installationId: uuid().notNull(),
    platform: text({ enum: DEVICE_PLATFORMS }),
    appVersion: text(),
    osVersion: text(),
    firstSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "user_devices_platform_valid",
      sql`${t.platform} is null or ${t.platform} in ${DEVICE_PLATFORMS}`.inlineParams(),
    ),
    // 32 characters of `[0-9A-Za-z.+-]` = deviceVersionSchema in @rastreio/shared.
    check(
      "user_devices_app_version_format",
      sql`${t.appVersion} is null or ${t.appVersion} ~ '^[0-9A-Za-z.+-]{1,32}$'`,
    ),
    check(
      "user_devices_os_version_format",
      sql`${t.osVersion} is null or ${t.osVersion} ~ '^[0-9A-Za-z.+-]{1,32}$'`,
    ),
    check("user_devices_seen_order", sql`${t.lastSeenAt} >= ${t.firstSeenAt}`),
    uniqueIndex("user_devices_user_installation_unique").on(t.userId, t.installationId),
    // Daily fraud scan of shared devices (30 days) and the ban window (90 days).
    index("user_devices_installation_last_seen_idx").on(t.installationId, t.lastSeenAt),
    // Daily retention (90 days since last seen).
    index("user_devices_last_seen_idx").on(t.lastSeenAt),
  ],
);

/**
 * Installations of banned accounts (part 17; rule 11): the devices seen on an account in the last
 * 90 days when it is banned. Signup and login from one of them answer `403 account_banned` until a
 * superadmin lifts the device ban (`installation_ban_lifts`). A later account ban inserts a new row,
 * so a ban counts again after a lift; there is no unique index on the installation id. Append-only,
 * like `banned_cpfs`, and kept pointing to the pseudonym after account deletion.
 */
export const bannedInstallations = pgTable(
  "banned_installations",
  {
    id: uuid().primaryKey().defaultRandom(),
    installationId: uuid().notNull(),
    /** Account banned with this installation; the row stays after deletion. */
    sourceUserId: uuid()
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    // The latest ban per installation, compared with the latest lift.
    index("banned_installations_installation_created_idx").on(t.installationId, t.createdAt),
    index("banned_installations_source_user_idx").on(t.sourceUserId),
  ],
);

/**
 * Login sessions (section 3). Only `sha256(token)` is stored: whoever reads the database cannot use
 * a session. Deadlines are computed with the database clock only (see apps/api/src/auth).
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    /** Lowercase hex `sha256(token)`. The raw token (base64url, 43 chars) can never match. */
    tokenHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("sessions_token_hash_format", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check("sessions_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    uniqueIndex("sessions_token_hash_unique").on(t.tokenHash),
    index("sessions_user_idx").on(t.userId),
  ],
);

/**
 * Proof of which terms and privacy policy version a user accepted, and when (section 13).
 * One row per acceptance, never updated (`terms_acceptances_immutable`).
 */
export const termsAcceptances = pgTable(
  "terms_acceptances",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    termsVersion: text().notNull(),
    acceptedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // 32 = TERMS_VERSION_MAX_LENGTH in @rastreio/shared.
    check("terms_acceptances_version_length", sql`length(${t.termsVersion}) between 1 and 32`),
    uniqueIndex("terms_acceptances_user_version_unique").on(t.userId, t.termsVersion),
  ],
);

/**
 * Attempt limit scopes (rule 11). Same list as the keys of `THROTTLE_RULES` in
 * apps/api/src/auth/auth.constants.ts (not imported: db:generate stays independent of the app code);
 * the int-spec compares both. New scopes change the check with a migration.
 */
const THROTTLE_SCOPES = [
  "login_ip",
  "login_email_ip",
  "login_email",
  "signup_ip",
  "reset_request_ip",
  "reset_request_email",
  "verify_request_email",
  "reset_confirm_ip",
  "verify_confirm_ip",
  "delete_account_email",
  "link_code_email",
  "tracking_points_email",
  "wallet_password_email",
  "export_account_email",
  "admin_login_ip",
  "admin_login_email",
  "admin_verify_ip",
  "admin_verify_admin",
  "admin_reveal_email",
  "admin_view_points_email",
  "admin_view_receipt_email",
] as const;

/**
 * Attempt counters, one fixed window per (scope, key). `key_hash` is the lowercase hex
 * HMAC-SHA256 of the scope and the normalized email and/or IP with `THROTTLE_KEY_SECRET`
 * (auth/throttle-key.ts): no email or IP is stored, and without the secret a key cannot be reversed.
 * No FK and no `created_at` (minimization); expired rows are purged by ThrottleService.
 */
export const authThrottles = pgTable(
  "auth_throttles",
  {
    scope: text({ enum: THROTTLE_SCOPES }).notNull(),
    keyHash: text().notNull(),
    attempts: integer().notNull(),
    /** End of the window. */
    expiresAt: timestamp({ withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ name: "auth_throttles_pk", columns: [t.scope, t.keyHash] }),
    check("auth_throttles_scope_valid", sql`${t.scope} in ${THROTTLE_SCOPES}`.inlineParams()),
    check("auth_throttles_key_hash_format", sql`${t.keyHash} ~ '^[0-9a-f]{64}$'`),
    check("auth_throttles_attempts_valid", sql`${t.attempts} >= 1`),
    index("auth_throttles_expires_idx").on(t.expiresAt),
  ],
);

/**
 * What an email token is for. Same list as the keys of `EMAIL_TOKEN_TTL_MINUTES` in
 * apps/api/src/auth/auth.constants.ts (the int-spec compares both).
 */
const EMAIL_TOKEN_PURPOSES = ["password_reset", "email_verification"] as const;

/**
 * Single-use tokens sent by email (section 3): at most 3 valid per user and purpose, and using one
 * deletes them all (auth/email-token.service.ts). Only `sha256(token)` is stored, as in `sessions`.
 * No email column: the recipient is `users.email` at send time. Deleted with the account (plan 0008).
 * Expired rows are purged by EmailTokenService (plan 0006).
 */
export const emailTokens = pgTable(
  "email_tokens",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    purpose: text({ enum: EMAIL_TOKEN_PURPOSES }).notNull(),
    /** Lowercase hex `sha256(token)`. The raw token (base64url, 43 chars) can never match. */
    tokenHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "email_tokens_purpose_valid",
      sql`${t.purpose} in ${EMAIL_TOKEN_PURPOSES}`.inlineParams(),
    ),
    check("email_tokens_token_hash_format", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check("email_tokens_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    uniqueIndex("email_tokens_token_hash_unique").on(t.tokenHash),
    index("email_tokens_user_purpose_idx").on(t.userId, t.purpose),
    index("email_tokens_expires_idx").on(t.expiresAt),
  ],
);

/** Support panel roles (part 12). Same list as ADMIN_ROLES in @rastreio/shared. */
const ADMIN_ROLES = ["superadmin", "support"] as const;

/**
 * Support panel accounts (part 12; rule 12). Separate from `users`; created only by the server
 * command `admin:create`, never through the site.
 */
export const admins = pgTable(
  "admins",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Always lowercase (`admins_email_lowercase`), so the plain unique index is case-insensitive. */
    email: text().notNull(),
    passwordHash: text().notNull(),
    role: text({ enum: ADMIN_ROLES }).notNull(),
    createdAt: createdAt(),
    /** Disabled admins cannot sign in or keep a session; the row stays for the audit FK. */
    disabledAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("admins_role_valid", sql`${t.role} in ${ADMIN_ROLES}`.inlineParams()),
    check("admins_email_lowercase", sql`${t.email} = lower(${t.email})`),
    uniqueIndex("admins_email_unique").on(t.email),
  ],
);

/**
 * Device ban lifts (part 17; rule 12): a superadmin lifts a banned installation with a reason,
 * logged in `admin_actions` in the same transaction. Append-only like the rest; a ban counts only
 * when the latest ban row of the installation is newer than the latest lift. Stored with the full
 * installation id for enforcement and kept after account deletion like `banned_installations`.
 */
export const installationBanLifts = pgTable(
  "installation_ban_lifts",
  {
    id: uuid().primaryKey().defaultRandom(),
    installationId: uuid().notNull(),
    /** Admin who lifted the device ban; the row stays after the admin is disabled. */
    liftedBy: uuid()
      .notNull()
      .references(() => admins.id),
    /** Same 1..500 characters limit as `admin_actions_reason_length`. */
    reason: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("installation_ban_lifts_reason_length", sql`char_length(${t.reason}) between 1 and 500`),
    index("installation_ban_lifts_installation_created_idx").on(t.installationId, t.createdAt),
  ],
);

/**
 * One-time sign-in challenges (part 12): the first step (`POST /admin/login`) always creates a row,
 * with `admin_id` null when the email is unknown, the password is wrong or the admin is disabled,
 * so the response shape and timing do not reveal which admins exist. Only `sha256(code)` is stored;
 * the 6-digit code is emailed only for a valid password. 10 min TTL, at most 5 attempts, one use.
 */
export const adminLoginCodes = pgTable(
  "admin_login_codes",
  {
    id: uuid().primaryKey().defaultRandom(),
    adminId: uuid().references(() => admins.id),
    /** Lowercase hex `sha256(code)`. */
    codeHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    attempts: integer().notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    check("admin_login_codes_code_hash_format", sql`${t.codeHash} ~ '^[0-9a-f]{64}$'`),
    check("admin_login_codes_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    check("admin_login_codes_attempts_valid", sql`${t.attempts} between 0 and 5`),
    index("admin_login_codes_admin_idx").on(t.adminId),
    index("admin_login_codes_expires_idx").on(t.expiresAt),
  ],
);

/**
 * Support panel sessions (part 12; ADR 0012): opaque token in the `x-admin-session` header, stored
 * only as `sha256(token)`. Deadlines use the database clock: 30 min idle (`last_seen_at`) and 8 h
 * absolute (`expires_at = created_at + 8 h`).
 */
export const adminSessions = pgTable(
  "admin_sessions",
  {
    id: uuid().primaryKey().defaultRandom(),
    adminId: uuid()
      .notNull()
      .references(() => admins.id),
    /** Lowercase hex `sha256(token)`. */
    tokenHash: text().notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    ip: text().notNull(),
  },
  (t) => [
    check("admin_sessions_token_hash_format", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check("admin_sessions_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    uniqueIndex("admin_sessions_token_hash_unique").on(t.tokenHash),
    index("admin_sessions_admin_idx").on(t.adminId),
  ],
);

/**
 * Append-only audit log of the support panel (part 12; rule 12): who, when, from which IP, what was
 * done, to which target, the reason (required on mutating actions) and the before/after snapshots.
 * Triggers (`admin_actions_append_only`, `admin_actions_no_truncate` in
 * drizzle/0037_support_admin.sql) refuse UPDATE, DELETE and TRUNCATE.
 */
export const adminActions = pgTable(
  "admin_actions",
  {
    id: uuid().primaryKey().defaultRandom(),
    adminId: uuid()
      .notNull()
      .references(() => admins.id),
    at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    ip: text().notNull(),
    action: text().notNull(),
    targetType: text(),
    targetId: text(),
    reason: text(),
    before: jsonb(),
    after: jsonb(),
  },
  (t) => [
    check("admin_actions_action_length", sql`char_length(${t.action}) between 1 and 100`),
    check(
      "admin_actions_reason_length",
      sql`${t.reason} is null or char_length(${t.reason}) between 1 and 500`,
    ),
    index("admin_actions_at_idx").on(t.at.desc()),
    index("admin_actions_admin_idx").on(t.adminId),
  ],
);

/**
 * Lifecycle of a load (section 5). `closed` always carries an `outcome`.
 * `payment_expired` means the Pix was never paid: no money moved, so no outcome.
 */
const LOAD_STATUSES = [
  "awaiting_payment",
  "payment_expired",
  "paid",
  "linked",
  "tracking",
  "closed",
] as const;

/**
 * Where the R$ 15 ends up. Exactly one per load, decided once (section 8).
 * `low_coverage` is legacy: only loads closed before part 14 (ADR 0050).
 */
const LOAD_OUTCOMES = [
  "completed",
  "cancelled",
  "code_expired",
  "low_coverage",
  "unproven_delivery",
] as const;

/** What closed a tracked load: the receipt photo or the shipper's confirmation (section 6.4). */
const LOAD_CLOSERS = ["receipt", "shipper"] as const;

export const loads = pgTable(
  "loads",
  {
    id: uuid().primaryKey().defaultRandom(),
    shipperId: uuid()
      .notNull()
      .references(() => users.id),
    /** Current driver. Null until a code is used, and again after a swap. */
    driverId: uuid().references(() => users.id),
    status: text({ enum: LOAD_STATUSES }).notNull().default("awaiting_payment"),
    outcome: text({ enum: LOAD_OUTCOMES }),
    /** Optional load name (section 5.1). */
    name: text(),

    /** Prices are copied from RULES at creation, so later price changes never touch old loads. */
    priceCents: integer().notNull(),
    /** Part of the price paid with credit (section 4.2); the Pix part is the rest. Never changes. */
    creditAppliedCents: integer().notNull().default(0),
    /** Idempotency key of the creation, one per submission (plan 0021). Never changes. */
    createRequestId: uuid().notNull(),
    driverRewardCents: integer().notNull(),
    platformShareCents: integer().notNull(),

    pickupAddress: text().notNull(),
    pickupLat: doublePrecision().notNull(),
    pickupLng: doublePrecision().notNull(),
    dropoffAddress: text().notNull(),
    dropoffLat: doublePrecision().notNull(),
    dropoffLng: doublePrecision().notNull(),

    /** Address corrections before tracking starts: at most 2 (section 5.4). */
    addressEdits: integer().notNull().default(0),
    /** Driver releases or withdrawals: at most 1 per load (section 5.6). */
    driverSwaps: integer().notNull().default(0),

    paidAt: timestamp({ withTimezone: true }),
    trackingStartedAt: timestamp({ withTimezone: true }),
    /** Location consent of the driver, written once when tracking starts (section 6.3). */
    trackingConsentVersion: text(),
    trackingConsentAt: timestamp({ withTimezone: true }),
    /** Legacy: the old pending shipper close (before part 14). Not written any more. */
    shipperClosedAt: timestamp({ withTimezone: true }),
    /** Legacy: the phone's sync confirmation (plan 0030b). Not written any more since part 14. */
    pointsSyncedAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    closedBy: text({ enum: LOAD_CLOSERS }),
    /** Driver interrupted the trip during tracking: ends at once as unproven_delivery (decision 0053). */
    interruptedAt: timestamp({ withTimezone: true }),
    /** Tracking coverage at closing (section 7), whole percent rounded down. */
    coveragePercent: integer(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("loads_status_valid", sql`${t.status} in ${LOAD_STATUSES}`.inlineParams()),
    check("loads_outcome_valid", sql`${t.outcome} in ${LOAD_OUTCOMES}`.inlineParams()),
    // 60 = RULES.LOAD_NAME_MAX_LENGTH in @rastreio/shared.
    check("loads_name_valid", sql`${t.name} is null or char_length(${t.name}) between 1 and 60`),
    // Money is never created: the split always adds up to the price (section 2).
    check(
      "loads_split_matches_price",
      sql`${t.driverRewardCents} + ${t.platformShareCents} = ${t.priceCents}`,
    ),
    check(
      "loads_amounts_non_negative",
      sql`${t.priceCents} > 0 and ${t.driverRewardCents} >= 0 and ${t.platformShareCents} >= 0`,
    ),
    check("loads_credit_applied_valid", sql`${t.creditAppliedCents} between 0 and ${t.priceCents}`),
    check("loads_address_edits_limit", sql`${t.addressEdits} between 0 and 2`),
    check("loads_driver_swaps_limit", sql`${t.driverSwaps} between 0 and 1`),
    check(
      "loads_coordinates_valid",
      sql`${t.pickupLat} between -90 and 90 and ${t.pickupLng} between -180 and 180 and ${t.dropoffLat} between -90 and 90 and ${t.dropoffLng} between -180 and 180`,
    ),
    // State checks: together they leave only the valid combinations (sections 5 and 8).
    check(
      "loads_paid_at_matches_status",
      sql`(${t.status} in ('awaiting_payment', 'payment_expired')) = (${t.paidAt} is null)`,
    ),
    check(
      "loads_closed_iff_closed_at",
      sql`(${t.status} = 'closed') = (${t.closedAt} is not null)`,
    ),
    // A closed load has exactly one outcome; an open load has none (section 8).
    check("loads_outcome_iff_closed", sql`(${t.status} = 'closed') = (${t.outcome} is not null)`),
    check(
      "loads_driver_matches_status",
      sql`${t.status} = 'closed' or (${t.status} in ('linked', 'tracking')) = (${t.driverId} is not null)`,
    ),
    check(
      "loads_tracking_start_matches_status",
      sql`${t.status} = 'closed' or (${t.status} = 'tracking') = (${t.trackingStartedAt} is not null)`,
    ),
    check(
      "loads_tracking_consent_complete",
      sql`(${t.trackingConsentVersion} is null) = (${t.trackingConsentAt} is null) and (${t.trackingConsentAt} is null or ${t.trackingStartedAt} is not null)`,
    ),
    // 32 = TERMS_VERSION_MAX_LENGTH in @rastreio/shared.
    check(
      "loads_tracking_consent_version_length",
      sql`length(${t.trackingConsentVersion}) between 1 and 32`,
    ),
    check(
      "loads_tracked_has_driver",
      sql`${t.trackingStartedAt} is null or ${t.driverId} is not null`,
    ),
    // Outcomes that give credit back are only possible before tracking starts (sections 5.5 and 8).
    check(
      "loads_outcome_matches_tracking",
      sql`${t.outcome} is null or (${t.outcome} in ('cancelled', 'code_expired')) = (${t.trackingStartedAt} is null)`,
    ),
    check(
      "loads_sync_after_shipper_close",
      sql`${t.pointsSyncedAt} is null or ${t.shipperClosedAt} is not null`,
    ),
    check("loads_closed_by_valid", sql`${t.closedBy} in ${LOAD_CLOSERS}`.inlineParams()),
    // An interrupted load closes at once as unproven_delivery, without a shipper close (decision 0053).
    check(
      "loads_interrupted_is_unproven",
      sql`${t.interruptedAt} is null or (${t.status} = 'closed' and ${t.outcome} = 'unproven_delivery' and ${t.trackingStartedAt} is not null and ${t.shipperClosedAt} is null and ${t.closedAt} = ${t.interruptedAt})`,
    ),
    // Coverage is informative only (sections 7 and 8; ADR 0050): a completed load can have any value.
    check(
      "loads_coverage_matches_outcome",
      sql`(${t.closedBy} is null) = (${t.coveragePercent} is null) and (${t.coveragePercent} is null or (${t.coveragePercent} between 0 and 100 and coalesce(${t.outcome} in ('completed', 'low_coverage'), false)))`,
    ),
    // A driver has at most 1 active load (section 5.3).
    uniqueIndex("loads_one_active_per_driver")
      .on(t.driverId)
      .where(sql`${t.status} in ('linked', 'tracking')`),
    uniqueIndex("loads_shipper_create_request_unique").on(t.shipperId, t.createRequestId),
    // The shipper's list, newest first (also serves the FK).
    index("loads_shipper_created_idx").on(t.shipperId, t.createdAt.desc()),
    // Cap of unpaid loads per shipper (plan 0021).
    index("loads_shipper_awaiting_payment_idx")
      .on(t.shipperId)
      .where(sql`${t.status} = 'awaiting_payment'`),
    // Daily fraud scan of closed loads (part 09).
    index("loads_closed_idx").on(t.closedAt).where(sql`${t.status} = 'closed'`),
  ],
);

/** Kind of money request (part 28); same list as `MONEY_REQUEST_KINDS` in @rastreio/shared. */
const MONEY_REQUEST_KINDS = [
  "reward_hold_decision",
  "pix_refund",
  "credit_refund",
  "reserve_payout",
  "outcome_correction",
] as const;

/** Same list as `MONEY_REQUEST_STATUSES` in @rastreio/shared (part 28). */
const MONEY_REQUEST_STATUSES = [
  "pending",
  "executed",
  "rejected",
  "cancelled",
  "failed",
  "expired",
] as const;

const MONEY_REQUEST_DECISIONS = ["release", "forfeit"] as const;

/**
 * Money actions of the support panel that need two superadmins, or 24 h with only one (part 28;
 * ADR 0043). Append-only except for one transition from `pending` to a final state, enforced by
 * the triggers in `drizzle/0045_money_requests.sql`; executing the request writes the money
 * effects by trigger in the same transaction.
 */
export const moneyRequests = pgTable(
  "money_requests",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text({ enum: MONEY_REQUEST_KINDS }).notNull(),
    status: text({ enum: MONEY_REQUEST_STATUSES }).notNull().default("pending"),
    /** Computed by the insert trigger from the target when known, or given for `reserve_payout`. */
    amountCents: integer().notNull(),
    /** Target of `reward_hold_decision`, `credit_refund` and `outcome_correction`. */
    loadId: uuid().references(() => loads.id),
    /** Target of `reserve_payout`. */
    userId: uuid().references(() => users.id),
    /** Target of `pix_refund` (the received Pix payment to send back). */
    paymentEndToEndId: text(),
    /** `release` or `forfeit` for `reward_hold_decision`; null on every other kind. */
    decision: text({ enum: MONEY_REQUEST_DECISIONS }),
    reason: text().notNull(),
    /** Driver-facing message of a `forfeit` decision; required there, null otherwise. */
    driverMessage: text(),
    requestedBy: uuid()
      .notNull()
      .references(() => admins.id),
    decidedBy: uuid().references(() => admins.id),
    createdAt: createdAt(),
    /** Deadline for the author to execute when only one superadmin was active at request time. */
    notBefore: timestamp({ withTimezone: true }),
    decidedAt: timestamp({ withTimezone: true }),
    failureCode: text(),
  },
  (t) => [
    check("money_requests_kind_valid", sql`${t.kind} in ${MONEY_REQUEST_KINDS}`.inlineParams()),
    check(
      "money_requests_status_valid",
      sql`${t.status} in ${MONEY_REQUEST_STATUSES}`.inlineParams(),
    ),
    check(
      "money_requests_decision_valid",
      sql`${t.decision} is null or ${t.decision} in ${MONEY_REQUEST_DECISIONS}`.inlineParams(),
    ),
    check("money_requests_amount_non_negative", sql`${t.amountCents} >= 0`),
    check("money_requests_reason_length", sql`char_length(${t.reason}) between 1 and 500`),
    check(
      "money_requests_driver_message_length",
      sql`${t.driverMessage} is null or char_length(${t.driverMessage}) between 1 and 300`,
    ),
    check(
      "money_requests_driver_message_matches_decision",
      sql`(${t.decision} = 'forfeit') = (${t.driverMessage} is not null)`,
    ),
    check(
      "money_requests_payment_end_to_end_id_format",
      sql`${t.paymentEndToEndId} is null or ${t.paymentEndToEndId} ~ '^[A-Za-z0-9]{1,64}$'`,
    ),
    // Each kind has exactly the target column(s) it acts on, and `decision` only belongs to a
    // reward hold decision.
    check(
      "money_requests_target_matches_kind",
      sql`((${t.kind} in ('reward_hold_decision', 'credit_refund', 'outcome_correction') and ${t.loadId} is not null and ${t.userId} is null and ${t.paymentEndToEndId} is null) or (${t.kind} = 'pix_refund' and ${t.loadId} is null and ${t.userId} is null and ${t.paymentEndToEndId} is not null) or (${t.kind} = 'reserve_payout' and ${t.loadId} is null and ${t.userId} is not null and ${t.paymentEndToEndId} is null)) and ((${t.kind} = 'reward_hold_decision') = (${t.decision} is not null))`,
    ),
    // 10000 = RULES.RESERVE_PAYOUT_MAX_CENTS in @rastreio/shared.
    check(
      "money_requests_reserve_payout_amount_valid",
      sql`${t.kind} <> 'reserve_payout' or ${t.amountCents} between 1 and 10000`,
    ),
    check(
      "money_requests_decided_by_matches_status",
      sql`(${t.status} in ('executed', 'rejected', 'cancelled', 'failed')) = (${t.decidedBy} is not null)`,
    ),
    check(
      "money_requests_decided_at_matches_status",
      sql`(${t.status} = 'pending') = (${t.decidedAt} is null)`,
    ),
    check(
      "money_requests_failure_code_matches_status",
      sql`(${t.status} = 'failed') = (${t.failureCode} is not null)`,
    ),
    check(
      "money_requests_failure_code_length",
      sql`${t.failureCode} is null or char_length(${t.failureCode}) between 1 and 100`,
    ),
    // One pending request per kind and target. Coalescing the nullable target columns is the
    // drizzle-orm way to write a partial `NULLS NOT DISTINCT` unique index (Postgres 17); the
    // sentinels cannot be real values (payment ids match `^[A-Za-z0-9]{1,64}$`, uuids are random).
    uniqueIndex("money_requests_pending_target_unique")
      .on(
        t.kind,
        sql`coalesce(${t.loadId}, '00000000-0000-4000-8000-000000000000'::uuid)`,
        sql`coalesce(${t.userId}, '00000000-0000-4000-8000-000000000000'::uuid)`,
        sql`coalesce(${t.paymentEndToEndId}, '')`,
      )
      .where(sql`${t.status} = 'pending'`),
    index("money_requests_created_idx").on(t.createdAt),
  ],
);

const LOAD_ADDRESS_EDIT_FIELDS = ["pickup", "dropoff"] as const;

/**
 * Every address correction of a load (section 5.4): append-only, one row per changed point.
 * Rows of the same correction share `created_at` (the database clock of the request).
 */
export const loadAddressEdits = pgTable(
  "load_address_edits",
  {
    id: uuid().primaryKey().defaultRandom(),
    loadId: uuid()
      .notNull()
      .references(() => loads.id),
    field: text({ enum: LOAD_ADDRESS_EDIT_FIELDS }).notNull(),
    fromAddress: text().notNull(),
    fromLat: doublePrecision().notNull(),
    fromLng: doublePrecision().notNull(),
    toAddress: text().notNull(),
    toLat: doublePrecision().notNull(),
    toLng: doublePrecision().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "load_address_edits_field_valid",
      sql`${t.field} in ${LOAD_ADDRESS_EDIT_FIELDS}`.inlineParams(),
    ),
    check(
      "load_address_edits_coordinates_valid",
      sql`${t.fromLat} between -90 and 90 and ${t.fromLng} between -180 and 180 and ${t.toLat} between -90 and 90 and ${t.toLng} between -180 and 180`,
    ),
    index("load_address_edits_load_idx").on(t.loadId, t.createdAt),
  ],
);

const LOAD_CODE_STATUSES = ["active", "used", "revoked", "expired"] as const;
/** Who revoked a load code: the shipper, the driver (on a swap) or the idle-deadline job (section 5.6). */
export const LOAD_CODE_REVOKERS = ["shipper", "driver", "idle"] as const;

/**
 * Single-use codes that link a driver to a load (section 5.2).
 * A swap revokes the current code and issues a new one, so a load may have several rows.
 */
export const loadCodes = pgTable(
  "load_codes",
  {
    id: uuid().primaryKey().defaultRandom(),
    loadId: uuid()
      .notNull()
      .references(() => loads.id),
    /** Normalized (uppercase, no separators) by `normalizeLoadCode` from @rastreio/shared. */
    code: text().notNull(),
    /** `active` = not used, revoked or expired by the job; also check `expiresAt`. */
    status: text({ enum: LOAD_CODE_STATUSES }).notNull().default("active"),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    usedAt: timestamp({ withTimezone: true }),
    /** History only: never use it to authorize access. */
    usedBy: uuid().references(() => users.id),
    /** When and who revoked the code; both null on codes revoked before this column existed. */
    revokedAt: timestamp({ withTimezone: true }),
    revokedBy: text({ enum: LOAD_CODE_REVOKERS }),
    createdAt: createdAt(),
  },
  (t) => [
    check("load_codes_status_valid", sql`${t.status} in ${LOAD_CODE_STATUSES}`.inlineParams()),
    // Same alphabet as CODE_ALPHABET in @rastreio/shared; the int-spec compares both.
    check("load_codes_format", sql`${t.code} ~ '^[2-9A-HJKMNP-Z]{12}$'`),
    check("load_codes_use_complete", sql`(${t.usedAt} is null) = (${t.usedBy} is null)`),
    check(
      "load_codes_use_matches_status",
      sql`(${t.status} <> 'active' or ${t.usedAt} is null) and (${t.status} <> 'used' or ${t.usedAt} is not null)`,
    ),
    check(
      "load_codes_revoked_by_valid",
      sql`${t.revokedBy} is null or ${t.revokedBy} in ${LOAD_CODE_REVOKERS}`.inlineParams(),
    ),
    check(
      "load_codes_revoked_fields_together",
      sql`(${t.revokedAt} is null) = (${t.revokedBy} is null)`,
    ),
    check(
      "load_codes_revoked_matches_status",
      sql`${t.revokedAt} is null or ${t.status} = 'revoked'`,
    ),
    uniqueIndex("load_codes_code_unique").on(t.code),
    uniqueIndex("load_codes_one_active_per_load").on(t.loadId).where(sql`${t.status} = 'active'`),
    // A driver's last result without an active load looks up their revoked codes.
    index("load_codes_driver_revoked_idx").on(t.usedBy).where(sql`${t.status} = 'revoked'`),
    // Daily fraud scan of recent revocations (part 09).
    index("load_codes_revoked_at_idx").on(t.revokedAt).where(sql`${t.revokedAt} is not null`),
  ],
);

/**
 * GPS points sent in batches by the app (section 6.2).
 * `recordedAt` is the device time and is what coverage uses (section 7);
 * the primary key (load, recorded time) makes retried batch uploads idempotent.
 * Raw points are deleted 90 days after the load ends (section 6.3; `route_summaries`).
 */
export const trackingPoints = pgTable(
  "tracking_points",
  {
    loadId: uuid()
      .notNull()
      .references(() => loads.id),
    recordedAt: timestamp({ withTimezone: true }).notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    lat: doublePrecision().notNull(),
    lng: doublePrecision().notNull(),
    accuracyMeters: real(),
    /** Point came from a mock-location provider (section 7). Flagged, not rejected. */
    isMocked: boolean().notNull().default(false),
  },
  (t) => [
    primaryKey({ name: "tracking_points_load_recorded_pk", columns: [t.loadId, t.recordedAt] }),
    check(
      "tracking_points_coordinates_valid",
      sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`,
    ),
    // In Postgres, NaN sorts above every number, so `>= 0` alone would accept NaN and Infinity.
    check(
      "tracking_points_accuracy_non_negative",
      sql`${t.accuracyMeters} is null or (${t.accuracyMeters} >= 0 and ${t.accuracyMeters} < 'Infinity')`,
    ),
  ],
);

/** What stays of a route after its raw points are deleted (section 6.3): coarse positions only. */
export const routeSummaries = pgTable(
  "route_summaries",
  {
    loadId: uuid()
      .primaryKey()
      .references(() => loads.id),
    pointCount: integer().notNull(),
    mockedCount: integer().notNull(),
    firstRecordedAt: timestamp({ withTimezone: true }).notNull(),
    lastRecordedAt: timestamp({ withTimezone: true }).notNull(),
    distanceMeters: integer().notNull(),
    /** `[lat, lng]` with 2 decimal places, in time order. */
    path: jsonb().$type<[number, number][]>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "route_summaries_counts_valid",
      sql`${t.pointCount} > 0 and ${t.mockedCount} between 0 and ${t.pointCount} and ${t.distanceMeters} >= 0`,
    ),
  ],
);

/**
 * The delivery receipt of a load (section 6.4): at most one, never changed except setting
 * `photoDeletedAt` once, 90 days after the load ended (rule 13; `delivery_receipts_immutable`). The
 * photo itself is in the receipt storage, under `storageKey`; it is never served by a public URL.
 */
export const deliveryReceipts = pgTable(
  "delivery_receipts",
  {
    loadId: uuid()
      .primaryKey()
      .references(() => loads.id),
    driverId: uuid()
      .notNull()
      .references(() => users.id),
    /** Device time of the photo: the official end of the load. */
    takenAt: timestamp({ withTimezone: true }).notNull(),
    /** Where the photo was taken. */
    lat: doublePrecision().notNull(),
    lng: doublePrecision().notNull(),
    isMocked: boolean().notNull().default(false),
    storageKey: text().notNull(),
    sizeBytes: integer().notNull(),
    /** When the photo was deleted from storage (rule 13); set once, never cleared or changed. */
    photoDeletedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "delivery_receipts_coordinates_valid",
      sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`,
    ),
    check("delivery_receipts_size_valid", sql`${t.sizeBytes} > 0`),
    uniqueIndex("delivery_receipts_storage_key_unique").on(t.storageKey),
    index("delivery_receipts_driver_idx").on(t.driverId),
  ],
);

const FRAUD_FLAG_KINDS = [
  "mocked_location",
  "fast_receipt",
  "short_trip",
  "repeated_pair",
  "many_releases",
  "shared_device",
] as const;

/**
 * Signals found by the daily fraud task (part 09; sections 4.2 and 11), append-only. No signal moves
 * money by itself: support decides in part 12. `dedupe_key` makes each signal appear once.
 */
export const fraudFlags = pgTable(
  "fraud_flags",
  {
    id: uuid().primaryKey().defaultRandom(),
    kind: text({ enum: FRAUD_FLAG_KINDS }).notNull(),
    /** Stable key of the signal: kind + load, pair and week, or driver and week. */
    dedupeKey: text().notNull(),
    /** The load of a load signal (`mocked_location`, `fast_receipt`, `short_trip`). */
    loadId: uuid().references(() => loads.id),
    /** The driver under observation (the account the signal points to). */
    userId: uuid().references(() => users.id),
    /**
     * The shipper of a `repeated_pair` signal. `shared_device` leaves it null and puts every
     * account id in `details` (comma-separated), with the count in `details.accounts`.
     */
    otherUserId: uuid().references(() => users.id),
    /** Counts, measures and reason codes only, never coordinates or other personal data. */
    details: jsonb().$type<Record<string, number | boolean | string>>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    check("fraud_flags_kind_valid", sql`${t.kind} in ${FRAUD_FLAG_KINDS}`.inlineParams()),
    check("fraud_flags_dedupe_key_length", sql`char_length(${t.dedupeKey}) between 1 and 200`),
    check(
      "fraud_flags_load_matches_kind",
      sql`(${t.kind} in ('mocked_location', 'fast_receipt', 'short_trip')) = (${t.loadId} is not null)`,
    ),
    check(
      "fraud_flags_other_user_matches_kind",
      sql`(${t.kind} = 'repeated_pair') = (${t.otherUserId} is not null)`,
    ),
    uniqueIndex("fraud_flags_dedupe_key_unique").on(t.dedupeKey),
    index("fraud_flags_created_at_idx").on(t.createdAt.desc()),
    index("fraud_flags_user_idx").on(t.userId),
  ],
);

/** Same list as `PIX_PROVIDER_NAMES` of the API env (compared by schema.int-spec.ts). */
const PIX_PROVIDERS = ["fake"] as const;

/**
 * `creating`: saved, the provider has not answered yet; `pending`: Pix issued; `expired`: never paid
 * in time; `failed`: the provider refused or was down at creation. The last three are final.
 */
const PIX_CHARGE_STATUSES = ["creating", "pending", "paid", "expired", "failed"] as const;
const OPEN_PIX_CHARGE_STATUSES = ["creating", "pending"] as const;

/**
 * The charge can still be paid or expired. The partial index and the expiry query (plan 0021) must
 * use this same literal SQL, or the planner skips the index.
 */
export const isOpenPixCharge = (status: AnyPgColumn) =>
  sql`${status} in ${OPEN_PIX_CHARGE_STATUSES}`.inlineParams();

/**
 * One Pix charge per load (section 4.2). No personal data: the payer is never stored.
 * A financial record: it is only deleted after the retention period (`pix_charges_retention`).
 */
export const pixCharges = pgTable(
  "pix_charges",
  {
    /** Also the base of the Pix `txid`. */
    id: uuid().primaryKey().defaultRandom(),
    loadId: uuid()
      .notNull()
      .references(() => loads.id),
    provider: text({ enum: PIX_PROVIDERS }).notNull(),
    /** Set once, together with `copyPasteCode`, when the provider answers. */
    providerChargeId: text(),
    /** Part of the load price paid by Pix. */
    baseCents: integer().notNull(),
    /** Incoming Pix fee, copied at creation (section 4.1). */
    feeCents: integer().notNull(),
    /** What the shipper pays. */
    totalCents: integer().notNull(),
    copyPasteCode: text(),
    status: text({ enum: PIX_CHARGE_STATUSES }).notNull().default("creating"),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    paidAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("pix_charges_provider_valid", sql`${t.provider} in ${PIX_PROVIDERS}`.inlineParams()),
    check("pix_charges_status_valid", sql`${t.status} in ${PIX_CHARGE_STATUSES}`.inlineParams()),
    // Money is never created (section 2.3). A load fully paid with credit has no charge.
    check(
      "pix_charges_amounts_valid",
      sql`${t.baseCents} > 0 and ${t.feeCents} >= 0 and ${t.totalCents} = ${t.baseCents} + ${t.feeCents}`,
    ),
    check(
      "pix_charges_issued_pair",
      sql`(${t.providerChargeId} is null) = (${t.copyPasteCode} is null)`,
    ),
    check(
      "pix_charges_issued_matches_status",
      sql`(${t.status} <> 'creating' or ${t.providerChargeId} is null) and (${t.status} not in ('pending', 'paid') or ${t.providerChargeId} is not null)`,
    ),
    check(
      "pix_charges_paid_at_matches_status",
      sql`(${t.status} = 'paid') = (${t.paidAt} is not null)`,
    ),
    check("pix_charges_expires_after_created", sql`${t.expiresAt} > ${t.createdAt}`),
    check(
      "pix_charges_provider_charge_id_length",
      sql`length(${t.providerChargeId}) between 1 and 128`,
    ),
    check("pix_charges_copy_paste_length", sql`length(${t.copyPasteCode}) between 1 and 1024`),
    uniqueIndex("pix_charges_load_unique").on(t.loadId),
    uniqueIndex("pix_charges_provider_charge_unique").on(t.provider, t.providerChargeId),
    index("pix_charges_open_expires_idx").on(t.expiresAt).where(isOpenPixCharge(t.status)),
  ],
);

/**
 * What a received payment did: `applied` paid the load; the others go to support to be returned and
 * never become credit on their own (section 4.2).
 */
const PIX_PAYMENT_DISPOSITIONS = ["applied", "late", "duplicate", "amount_mismatch"] as const;

/**
 * Every Pix received, one row per `endToEndId`, append-only. No payer data. Cash reconciliation sums
 * it together with `pix_charge_reversals` (rule 11).
 */
export const pixPayments = pgTable(
  "pix_payments",
  {
    id: uuid().primaryKey().defaultRandom(),
    chargeId: uuid()
      .notNull()
      .references(() => pixCharges.id),
    endToEndId: text().notNull(),
    amountCents: integer().notNull(),
    disposition: text({ enum: PIX_PAYMENT_DISPOSITIONS }).notNull(),
    /** Provider time. */
    paidAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "pix_payments_disposition_valid",
      sql`${t.disposition} in ${PIX_PAYMENT_DISPOSITIONS}`.inlineParams(),
    ),
    check("pix_payments_amount_positive", sql`${t.amountCents} > 0`),
    check("pix_payments_end_to_end_id_format", sql`${t.endToEndId} ~ '^[A-Za-z0-9]{1,64}$'`),
    uniqueIndex("pix_payments_end_to_end_unique").on(t.endToEndId),
    uniqueIndex("pix_payments_one_applied_per_charge")
      .on(t.chargeId)
      .where(sql`${t.disposition} = 'applied'`),
    index("pix_payments_charge_idx").on(t.chargeId),
  ],
);

const PIX_REVERSAL_REASONS = ["med", "refund"] as const;
const PIX_REVERSAL_ORIGINS = ["webhook", "support"] as const;

/** Money sent back (MED and refunds), append-only: the charge stays `paid`. No payer data. */
export const pixChargeReversals = pgTable(
  "pix_charge_reversals",
  {
    id: uuid().primaryKey().defaultRandom(),
    chargeId: uuid()
      .notNull()
      .references(() => pixCharges.id),
    /** Of the return. */
    endToEndId: text().notNull(),
    amountCents: integer().notNull(),
    reason: text({ enum: PIX_REVERSAL_REASONS }).notNull(),
    origin: text({ enum: PIX_REVERSAL_ORIGINS }).notNull(),
    /** Original payment refunded by support (part 28); null for webhook reversals. */
    paymentEndToEndId: text(),
    /** The executed `pix_refund`/`credit_refund` request that caused a support reversal. */
    moneyRequestId: uuid().references(() => moneyRequests.id),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "pix_charge_reversals_reason_valid",
      sql`${t.reason} in ${PIX_REVERSAL_REASONS}`.inlineParams(),
    ),
    check(
      "pix_charge_reversals_origin_valid",
      sql`${t.origin} in ${PIX_REVERSAL_ORIGINS}`.inlineParams(),
    ),
    check("pix_charge_reversals_amount_positive", sql`${t.amountCents} > 0`),
    check(
      "pix_charge_reversals_end_to_end_id_format",
      sql`${t.endToEndId} ~ '^[A-Za-z0-9]{1,64}$'`,
    ),
    check(
      "pix_charge_reversals_payment_end_to_end_id_format",
      sql`${t.paymentEndToEndId} is null or ${t.paymentEndToEndId} ~ '^[A-Za-z0-9]{1,64}$'`,
    ),
    // A support reversal always belongs to a refund request and names the payment refunded; a
    // webhook reversal is only the reversal itself.
    check(
      "pix_charge_reversals_support_matches_origin",
      sql`(${t.origin} = 'support') = (${t.moneyRequestId} is not null and ${t.paymentEndToEndId} is not null)`,
    ),
    check(
      "pix_charge_reversals_support_is_refund",
      sql`${t.origin} <> 'support' or ${t.reason} = 'refund'`,
    ),
    uniqueIndex("pix_charge_reversals_end_to_end_unique").on(t.endToEndId),
    uniqueIndex("pix_charge_reversals_payment_end_to_end_unique").on(t.paymentEndToEndId),
    uniqueIndex("pix_charge_reversals_money_request_unique").on(t.moneyRequestId),
    index("pix_charge_reversals_charge_idx").on(t.chargeId),
  ],
);

/** Webhook notices already applied (idempotency); purged after 30 days by PixRecordsService. */
export const pixWebhookEvents = pgTable(
  "pix_webhook_events",
  {
    provider: text({ enum: PIX_PROVIDERS }).notNull(),
    eventId: text().notNull(),
    receivedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "pix_webhook_events_pk", columns: [t.provider, t.eventId] }),
    check("pix_webhook_events_event_id_length", sql`length(${t.eventId}) between 1 and 128`),
    index("pix_webhook_events_received_idx").on(t.receivedAt),
  ],
);

/**
 * Why the credit of a shipper changed (section 4.3). `cancelled` and `code_expired` are named as in
 * `LOAD_OUTCOMES`, so the guard compares them with `loads.outcome`.
 */
const CREDIT_ENTRY_KINDS = [
  "cancelled",
  "code_expired",
  "applied_to_load",
  "released_from_load",
  "account_deleted_forfeit",
  "refunded",
  "reserve_credit",
] as const;

/**
 * Ledger of the shipper credit, append-only (a correction is a new entry). Positive amounts enter
 * the balance, negative ones leave it.
 */
export const shipperCreditEntries = pgTable(
  "shipper_credit_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    shipperId: uuid()
      .notNull()
      .references(() => users.id),
    /** Null for the forfeit of the account deletion and for a reserve fund payout. */
    loadId: uuid().references(() => loads.id),
    kind: text({ enum: CREDIT_ENTRY_KINDS }).notNull(),
    amountCents: integer().notNull(),
    /** The `credit_refund` or `reserve_payout` request that wrote this entry (part 28). */
    moneyRequestId: uuid().references(() => moneyRequests.id),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "shipper_credit_entries_kind_valid",
      sql`${t.kind} in ${CREDIT_ENTRY_KINDS}`.inlineParams(),
    ),
    check(
      "shipper_credit_entries_sign_matches_kind",
      sql`${t.amountCents} <> 0 and (${t.kind} in ('applied_to_load', 'account_deleted_forfeit', 'refunded')) = (${t.amountCents} < 0)`,
    ),
    check(
      "shipper_credit_entries_load_matches_kind",
      sql`(${t.kind} in ('account_deleted_forfeit', 'reserve_credit')) = (${t.loadId} is null)`,
    ),
    check(
      "shipper_credit_entries_money_request_matches_kind",
      sql`(${t.kind} in ('refunded', 'reserve_credit')) = (${t.moneyRequestId} is not null)`,
    ),
    // Repeating an operation never writes twice.
    uniqueIndex("shipper_credit_entries_load_kind_unique").on(t.loadId, t.kind),
    uniqueIndex("shipper_credit_entries_money_request_unique").on(t.moneyRequestId),
    // A load gives credit at most once (sections 2.2 and 8).
    uniqueIndex("shipper_credit_entries_one_origin_per_load")
      .on(t.loadId)
      .where(sql`${t.kind} in ('cancelled', 'code_expired')`),
    uniqueIndex("shipper_credit_entries_one_forfeit_per_shipper")
      .on(t.shipperId)
      .where(sql`${t.kind} = 'account_deleted_forfeit'`),
    index("shipper_credit_entries_shipper_idx").on(t.shipperId, t.createdAt),
  ],
);

/**
 * Credit balance per shipper, written only by the ledger trigger. It exists so that concurrent uses
 * compete for one row; cash reconciliation compares it with the sum of the ledger (rule 11).
 */
export const shipperCreditBalances = pgTable(
  "shipper_credit_balances",
  {
    shipperId: uuid()
      .primaryKey()
      .references(() => users.id),
    balanceCents: integer().notNull(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Credit is never used beyond the balance (section 2.3).
    check("shipper_credit_balances_non_negative", sql`${t.balanceCents} >= 0`),
  ],
);

/** Same list as `PIX_KEY_TYPES` in @rastreio/shared. */
const PIX_KEY_TYPES = ["cpf", "email", "phone", "random"] as const;

/**
 * CPF and Pix key of a driver (sections 3 and 4.5): personal data, never logged, only sent masked.
 * The CPF never changes (`driver_payout_profiles_guard`, which also stamps `pix_key_changed_at`).
 * The account deletion erases the row, or only the key when money was already paid to that CPF.
 */
export const driverPayoutProfiles = pgTable(
  "driver_payout_profiles",
  {
    driverId: uuid()
      .primaryKey()
      .references(() => users.id),
    cpf: text().notNull(),
    pixKeyType: text({ enum: PIX_KEY_TYPES }),
    pixKey: text(),
    pixKeyChangedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check("driver_payout_profiles_cpf_format", sql`${t.cpf} ~ '^[0-9]{11}$'`),
    check(
      "driver_payout_profiles_key_type_valid",
      sql`${t.pixKeyType} in ${PIX_KEY_TYPES}`.inlineParams(),
    ),
    check("driver_payout_profiles_key_length", sql`length(${t.pixKey}) between 1 and 140`),
    check(
      "driver_payout_profiles_key_complete",
      sql`(${t.pixKey} is null) = (${t.pixKeyType} is null) and (${t.pixKey} is null) = (${t.pixKeyChangedAt} is null)`,
    ),
    // One CPF per active account (section 3).
    uniqueIndex("driver_payout_profiles_cpf_unique").on(t.cpf).where(sql`${t.pixKey} is not null`),
  ],
);

const WITHDRAWAL_STATUSES = ["processing", "paid", "failed"] as const;

/**
 * Withdrawals (section 4.5). Inserting one debits the ledger and `failed` credits it back, both by
 * trigger; `paid` and `failed` are final. `amountCents` leaves the balance; the driver gets
 * `amountCents - feeCents`. No CPF or key here.
 */
export const withdrawals = pgTable(
  "withdrawals",
  {
    id: uuid().primaryKey().defaultRandom(),
    driverId: uuid()
      .notNull()
      .references(() => users.id),
    /** Idempotency key, one per confirmation. */
    requestId: uuid().notNull(),
    provider: text({ enum: PIX_PROVIDERS }).notNull(),
    amountCents: integer().notNull(),
    feeCents: integer().notNull(),
    status: text({ enum: WITHDRAWAL_STATUSES }).notNull().default("processing"),
    createdAt: createdAt(),
    settledAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("withdrawals_provider_valid", sql`${t.provider} in ${PIX_PROVIDERS}`.inlineParams()),
    check("withdrawals_status_valid", sql`${t.status} in ${WITHDRAWAL_STATUSES}`.inlineParams()),
    check(
      "withdrawals_amounts_valid",
      sql`${t.feeCents} >= 0 and ${t.amountCents} > ${t.feeCents}`,
    ),
    check(
      "withdrawals_settled_matches_status",
      sql`(${t.status} = 'processing') = (${t.settledAt} is null)`,
    ),
    uniqueIndex("withdrawals_driver_request_unique").on(t.driverId, t.requestId),
    uniqueIndex("withdrawals_one_processing_per_driver")
      .on(t.driverId)
      .where(sql`${t.status} = 'processing'`),
  ],
);

const WALLET_ENTRY_KINDS = [
  "reward",
  "withdrawal",
  "withdrawal_reversal",
  "account_deleted_forfeit",
  "reward_forfeit",
  "reserve_credit",
  "reward_correction",
] as const;

/**
 * Ledger of the driver money, append-only and written by the database (rewards and withdrawals).
 * The balance is its sum; a credit counts as available from `availableAt`, a debit at once.
 * `driver_wallet_entries_guard` refuses a withdrawal above the available amount.
 */
export const driverWalletEntries = pgTable(
  "driver_wallet_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    driverId: uuid()
      .notNull()
      .references(() => users.id),
    kind: text({ enum: WALLET_ENTRY_KINDS }).notNull(),
    amountCents: integer().notNull(),
    loadId: uuid().references(() => loads.id),
    withdrawalId: uuid().references(() => withdrawals.id),
    /** The `reserve_payout` request that wrote a `reserve_credit` (part 28). */
    moneyRequestId: uuid().references(() => moneyRequests.id),
    availableAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "driver_wallet_entries_kind_valid",
      sql`${t.kind} in ${WALLET_ENTRY_KINDS}`.inlineParams(),
    ),
    check(
      "driver_wallet_entries_sign_matches_kind",
      sql`${t.amountCents} <> 0 and (${t.kind} in ('withdrawal', 'account_deleted_forfeit', 'reward_forfeit')) = (${t.amountCents} < 0)`,
    ),
    check(
      "driver_wallet_entries_origin_matches_kind",
      sql`(${t.kind} in ('reward', 'reward_correction', 'reward_forfeit')) = (${t.loadId} is not null) and (${t.kind} in ('withdrawal', 'withdrawal_reversal')) = (${t.withdrawalId} is not null) and (${t.kind} = 'reserve_credit') = (${t.moneyRequestId} is not null)`,
    ),
    // A load pays at most once (reward or correction) and has at most one forfeit; a withdrawal is
    // debited and returned at most once.
    uniqueIndex("driver_wallet_entries_load_paying_unique")
      .on(t.loadId)
      .where(sql`${t.kind} in ('reward', 'reward_correction')`),
    uniqueIndex("driver_wallet_entries_load_forfeit_unique")
      .on(t.loadId)
      .where(sql`${t.kind} = 'reward_forfeit'`),
    uniqueIndex("driver_wallet_entries_withdrawal_kind_unique").on(t.withdrawalId, t.kind),
    uniqueIndex("driver_wallet_entries_money_request_unique").on(t.moneyRequestId),
    uniqueIndex("driver_wallet_entries_one_forfeit_per_driver")
      .on(t.driverId)
      .where(sql`${t.kind} = 'account_deleted_forfeit'`),
    index("driver_wallet_entries_driver_idx").on(t.driverId, t.createdAt),
  ],
);

export const REWARD_HOLD_REASONS = ["mocked_location", "pix_returned"] as const;

/**
 * Analysis that holds a driver's reward (part 27): append-only, written by the database only. A
 * reward of a load with a hold is released 7 days after the latest hold
 * (`wallet_entry_available_at`); without a decision it is released on its own on that date.
 */
export const rewardHolds = pgTable(
  "reward_holds",
  {
    id: uuid().primaryKey().defaultRandom(),
    loadId: uuid()
      .notNull()
      .references(() => loads.id),
    driverId: uuid()
      .notNull()
      .references(() => users.id),
    reason: text({ enum: REWARD_HOLD_REASONS }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check("reward_holds_reason_valid", sql`${t.reason} in ${REWARD_HOLD_REASONS}`.inlineParams()),
    uniqueIndex("reward_holds_load_reason_unique").on(t.loadId, t.reason),
    index("reward_holds_driver_idx").on(t.driverId),
  ],
);

const REWARD_HOLD_DECISIONS = MONEY_REQUEST_DECISIONS;

/**
 * Decision of a reward review (part 28): append-only, one per load, written by the database when a
 * `reward_hold_decision` money request executes. Releases the reward at once or supports the
 * `reward_forfeit` debit of the same amount.
 */
export const rewardHoldDecisions = pgTable(
  "reward_hold_decisions",
  {
    id: uuid().primaryKey().defaultRandom(),
    loadId: uuid()
      .notNull()
      .references(() => loads.id),
    moneyRequestId: uuid()
      .notNull()
      .references(() => moneyRequests.id),
    decision: text({ enum: REWARD_HOLD_DECISIONS }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "reward_hold_decisions_decision_valid",
      sql`${t.decision} in ${REWARD_HOLD_DECISIONS}`.inlineParams(),
    ),
    uniqueIndex("reward_hold_decisions_load_unique").on(t.loadId),
    uniqueIndex("reward_hold_decisions_money_request_unique").on(t.moneyRequestId),
  ],
);

/**
 * Outcome correction of an unproven load (part 28): append-only, one per load, written by the
 * database when an `outcome_correction` money request executes. The load itself stays immutable.
 */
export const loadOutcomeCorrections = pgTable(
  "load_outcome_corrections",
  {
    id: uuid().primaryKey().defaultRandom(),
    loadId: uuid()
      .notNull()
      .references(() => loads.id),
    moneyRequestId: uuid()
      .notNull()
      .references(() => moneyRequests.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("load_outcome_corrections_load_unique").on(t.loadId),
    uniqueIndex("load_outcome_corrections_money_request_unique").on(t.moneyRequestId),
  ],
);

const RESERVE_FUND_ENTRY_KINDS = ["load_completion", "payout"] as const;

/**
 * Reserve fund of the platform (ADR 0038; part 27; part 28): R$ 0,80 per completed load and
 * negative payouts approved by support, append-only. The database writes every entry; its sum is
 * part of what the platform owes (rule 11) and never goes negative.
 */
export const reserveFundEntries = pgTable(
  "reserve_fund_entries",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** Null only for a payout, which names a `reserve_payout` request instead. */
    loadId: uuid().references(() => loads.id),
    kind: text({ enum: RESERVE_FUND_ENTRY_KINDS }).notNull().default("load_completion"),
    /** The executed `reserve_payout` request (negative entry); null for a `load_completion`. */
    moneyRequestId: uuid().references(() => moneyRequests.id),
    /** One completion sets aside one entry; the trigger writes 80 = RULES.RESERVE_FUND_CENTS_PER_LOAD. */
    amountCents: bigint({ mode: "number" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      "reserve_fund_entries_kind_valid",
      sql`${t.kind} in ${RESERVE_FUND_ENTRY_KINDS}`.inlineParams(),
    ),
    check(
      "reserve_fund_entries_sign_matches_kind",
      sql`${t.amountCents} <> 0 and (${t.kind} = 'payout') = (${t.amountCents} < 0)`,
    ),
    check(
      "reserve_fund_entries_origin_matches_kind",
      sql`(${t.kind} = 'load_completion' and ${t.loadId} is not null and ${t.moneyRequestId} is null) or (${t.kind} = 'payout' and ${t.loadId} is null and ${t.moneyRequestId} is not null)`,
    ),
    uniqueIndex("reserve_fund_entries_load_unique").on(t.loadId),
    uniqueIndex("reserve_fund_entries_money_request_unique").on(t.moneyRequestId),
  ],
);

/**
 * Daily cash reconciliation (rule 11; plan 09): append-only snapshots of what the provider holds
 * against what the platform owes. `ok` is false when there is a shortfall or a shipper credit
 * balance differs from its ledger; new withdrawals are paused while the latest row is not ok.
 */
export const cashReconciliations = pgTable(
  "cash_reconciliations",
  {
    id: uuid().primaryKey().defaultRandom(),
    ranAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** `PixProvider.balanceCents()` (the latest read when the two reads differ). */
    providerBalanceCents: bigint({ mode: "number" }).notNull(),
    /** Sum of `shipper_credit_balances.balance_cents`. */
    shipperCreditsCents: bigint({ mode: "number" }).notNull(),
    /** Sum of `loads.driver_reward_cents` of loads in `paid`, `linked` or `tracking`. */
    activeRewardsCents: bigint({ mode: "number" }).notNull(),
    /**
     * Sum of `loads.credit_applied_cents` of loads in `awaiting_payment`: credit already debited
     * from the shipper balance and not yet received by Pix, so still owed to the shipper.
     */
    pendingCreditCents: bigint({ mode: "number" }).notNull().default(0),
    /** Sum of `driver_wallet_entries.amount_cents` (pending plus available, not yet withdrawn). */
    driverBalancesCents: bigint({ mode: "number" }).notNull(),
    /** Sum of `withdrawals.amount_cents` with status `processing`. */
    withdrawalsInFlightCents: bigint({ mode: "number" }).notNull(),
    /** Sum of `reserve_fund_entries.amount_cents`. */
    reserveFundCents: bigint({ mode: "number" }).notNull(),
    /** Count of balances that differ from their shipper credit ledger (`findCreditBalanceMismatches`). */
    creditMismatches: integer().notNull(),
    /**
     * `max(0, owed - provider balance)`, where `owed` is the six liability columns. When the
     * provider balance was not stable across the snapshot and both reads did not confirm the
     * shortfall, it is recorded as 0 (see `CashReconciliationService.run`).
     */
    shortfallCents: bigint({ mode: "number" }).notNull(),
    ok: boolean().notNull(),
  },
  (t) => [
    check("cash_reconciliations_shortfall_non_negative", sql`${t.shortfallCents} >= 0`),
    check("cash_reconciliations_credit_mismatches_non_negative", sql`${t.creditMismatches} >= 0`),
    check(
      "cash_reconciliations_parts_non_negative",
      sql`${t.shipperCreditsCents} >= 0 and ${t.activeRewardsCents} >= 0 and ${t.pendingCreditCents} >= 0 and ${t.driverBalancesCents} >= 0 and ${t.withdrawalsInFlightCents} >= 0 and ${t.reserveFundCents} >= 0`,
    ),
    check(
      "cash_reconciliations_ok_matches",
      sql`${t.ok} = (${t.shortfallCents} = 0 and ${t.creditMismatches} = 0)`,
    ),
    index("cash_reconciliations_ran_at_idx").on(t.ranAt.desc()),
  ],
);

/** Same list as the notification triggers and texts (part 08). */
export const NOTIFICATION_KINDS = [
  "driver_linked",
  "tracking_started",
  "load_completed",
  "reward_pending",
  "load_unproven",
  "load_cancelled",
  "address_edited",
  "driver_released",
  "reward_available",
  "reward_held",
  "reward_released",
  "reward_forfeited",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

const NOTIFICATION_STATUSES = ["pending", "sent", "failed"] as const;

/**
 * Transactional e-mail outbox (part 08). Event triggers insert one row per recipient and event in
 * the same transaction as the event; `dedupe_key` makes every notification happen once.
 * `NotificationOutboxService` sends due `pending` rows, retries failed attempts with exponential
 * backoff and marks final `failed` rows; `failed` with `attempts = 0` means the recipient was
 * skipped at send time (deleted, banned or notifications off). Sent and failed rows are deleted
 * after 30 days. Rows stay with the pseudonymous account after deletion.
 */
export const notificationOutbox = pgTable(
  "notification_outbox",
  {
    id: uuid().primaryKey().defaultRandom(),
    userId: uuid()
      .notNull()
      .references(() => users.id),
    kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
    /** Nullable for future notifications that are not tied to a load; today every event sets it. */
    loadId: uuid().references(() => loads.id),
    /** Unique per event and recipient: `<kind>:<load_id>:<user_id>` (address edits add the time). */
    dedupeKey: text().notNull(),
    createdAt: createdAt(),
    status: text({ enum: NOTIFICATION_STATUSES }).notNull().default("pending"),
    /** Send attempts; 0 on a skipped recipient, at most 5 before a failed row. */
    attempts: integer().notNull().default(0),
    nextAttemptAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp({ withTimezone: true }),
  },
  (t) => [
    check("notification_outbox_kind_valid", sql`${t.kind} in ${NOTIFICATION_KINDS}`.inlineParams()),
    check(
      "notification_outbox_status_valid",
      sql`${t.status} in ${NOTIFICATION_STATUSES}`.inlineParams(),
    ),
    check(
      "notification_outbox_dedupe_key_length",
      sql`char_length(${t.dedupeKey}) between 1 and 200`,
    ),
    check("notification_outbox_attempts_valid", sql`${t.attempts} between 0 and 5`),
    check(
      "notification_outbox_sent_at_matches_status",
      sql`(${t.status} = 'sent') = (${t.sentAt} is not null)`,
    ),
    uniqueIndex("notification_outbox_dedupe_key_unique").on(t.dedupeKey),
    // Due pending rows, oldest first (the worker).
    index("notification_outbox_due_idx")
      .on(t.nextAttemptAt, t.createdAt)
      .where(sql`${t.status} = 'pending'`),
    // Retention of sent and failed rows (30 days).
    index("notification_outbox_created_at_idx").on(t.createdAt),
    index("notification_outbox_user_idx").on(t.userId),
  ],
);
