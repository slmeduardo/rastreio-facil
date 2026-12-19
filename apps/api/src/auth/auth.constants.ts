import {
  ACCOUNT_DELETION_BLOCKING_STATUSES,
  type AccountDeletionBlockingStatus,
  type UserRole,
} from "@rastreio/shared";

/** A session lives 30 days since its last use (sliding)... */
export const SESSION_TTL_DAYS = 30;
/** ...is pushed back at most once a day (renewed when less than TTL - 1 days are left)... */
export const SESSION_RENEW_AFTER_DAYS = 1;
/** ...and never outlives 180 days since login (absolute cap). */
export const SESSION_MAX_AGE_DAYS = 180;

/** OWASP Password Storage Cheat Sheet: Argon2id, m = 19 MiB, t = 2, p = 1. */
export const ARGON2_PARAMS = {
  memory: 19456,
  passes: 2,
  parallelism: 1,
  tagLength: 32,
} as const;
export const ARGON2_SALT_BYTES = 16;

/** Upper bounds accepted when reading parameters from a stored hash: a corrupt row never costs GiBs. */
export const ARGON2_LIMITS = { memory: 65536, passes: 10, parallelism: 4 } as const;

export const USERS_EMAIL_UNIQUE = "users_email_unique";

/**
 * Password hashes computed at once per process, and how many may wait (decision 5 of plan 0004):
 * libuv has 4 threads (also used by DNS and fs) and each hash takes ~19 MiB. A full queue answers
 * `503` at once. Raising these depends on `UV_THREADPOOL_SIZE`, set by the deploy.
 */
export const HASH_MAX_CONCURRENCY = 2;
export const HASH_MAX_QUEUE = 16;

export type ThrottleKind = "ip" | "email_ip" | "email";

export interface ThrottleRule {
  /** What the key is made of: the client IP (/64 for IPv6), the email plus the IP, or the email. */
  kind: ThrottleKind;
  limit: number;
  windowMinutes: number;
}

/**
 * Attempt limits (rule 11; numbers [A CONFIRMAR], plan 0004 "Em aberto" 1). The keys are the
 * `auth_throttles_scope_valid` check list (`THROTTLE_SCOPES` in db/schema.ts; the int-spec compares
 * both). Login: only failures count for `login_ip` (a success refunds), and a success clears the
 * two email scopes. Signup and password reset requests: every attempt counts, account or not
 * (plan 0005, decision 9). Email verification requests: every request of an unverified account
 * counts, keyed by its email (plan 0006). The two confirmations by link: only invalid tokens count,
 * one scope per route, so a valid token is never refused (decision 4 of plan 0006). Account deletion:
 * every attempt counts, keyed by the session's email; a `503` gives the attempt back and an active
 * load (`409`, the password was right) clears it (decision 5 of plan 0008).
 */
export const THROTTLE_RULES = {
  login_ip: { kind: "ip", limit: 50, windowMinutes: 15 },
  login_email_ip: { kind: "email_ip", limit: 10, windowMinutes: 15 },
  login_email: { kind: "email", limit: 100, windowMinutes: 60 },
  signup_ip: { kind: "ip", limit: 30, windowMinutes: 60 },
  reset_request_ip: { kind: "ip", limit: 30, windowMinutes: 60 },
  reset_request_email: { kind: "email", limit: 3, windowMinutes: 60 },
  verify_request_email: { kind: "email", limit: 3, windowMinutes: 60 },
  reset_confirm_ip: { kind: "ip", limit: 30, windowMinutes: 60 },
  verify_confirm_ip: { kind: "ip", limit: 30, windowMinutes: 60 },
  delete_account_email: { kind: "email", limit: 5, windowMinutes: 60 },
  // Wrong load codes block the driver account for a while (rule 5.2). Only they keep the attempt.
  link_code_email: { kind: "email", limit: 10, windowMinutes: 60 },
  // Point uploads of a driver (every request counts): room to drain days of offline queue.
  tracking_points_email: { kind: "email", limit: 120, windowMinutes: 10 },
  // Password asked again to set the Pix key: a stolen session cannot guess it (nor probe CPFs).
  wallet_password_email: { kind: "email", limit: 5, windowMinutes: 60 },
  // Account data export (rule 13): 5 downloads per hour per account.
  export_account_email: { kind: "email", limit: 5, windowMinutes: 60 },
  // Support panel sign-in (part 12; rule 12): password and code attempts by IP and by email.
  admin_login_ip: { kind: "ip", limit: 30, windowMinutes: 15 },
  admin_login_email: { kind: "email", limit: 10, windowMinutes: 15 },
  admin_verify_ip: { kind: "ip", limit: 30, windowMinutes: 15 },
  // Failed code attempts per admin across challenges: 20 per 24 h; when reached, new challenges
  // are disabled for that admin until the window expires. Keyed by the admin id in the email slot.
  admin_verify_admin: { kind: "email", limit: 20, windowMinutes: 24 * 60 },
  // Support panel reads by admin (part 12): 30 reveals and 60 points/receipt views per hour.
  admin_reveal_email: { kind: "email", limit: 30, windowMinutes: 60 },
  admin_view_points_email: { kind: "email", limit: 60, windowMinutes: 60 },
  admin_view_receipt_email: { kind: "email", limit: 60, windowMinutes: 60 },
} as const satisfies Record<string, ThrottleRule>;

export type ThrottleScope = keyof typeof THROTTLE_RULES;

/** Expired `auth_throttles` rows are deleted at boot and then every 10 minutes. */
export const THROTTLE_PURGE_EVERY_MS = 10 * 60_000;

/**
 * Lifetime of an `email_tokens` row per purpose ([A CONFIRMAR], plan 0005 "Em aberto" 1). The keys
 * are the `email_tokens_purpose_valid` check list (`EMAIL_TOKEN_PURPOSES` in db/schema.ts; the
 * int-spec compares both). `email_verification` is used by plan 0006.
 */
export const EMAIL_TOKEN_TTL_MINUTES = {
  password_reset: 60,
  email_verification: 2880,
} as const;

export type EmailTokenPurpose = keyof typeof EMAIL_TOKEN_TTL_MINUTES;

/** `N` when it is an integer literal >= 1, otherwise `never`. */
type AtLeastOne<N extends number> = `${N}` extends "0" | `-${string}` | `${string}.${string}`
  ? never
  : number extends N
    ? never
    : N;

/** Compile-time guard: the argument must be an integer literal >= 1. */
function atLeastOne<const N extends number>(value: N & AtLeastOne<N>): N {
  return value;
}

/**
 * Valid tokens kept per user and purpose: asking again never kills the link already in hand
 * (decision 2 of plan 0005). Same number as the `reset_request_email` and `verify_request_email`
 * limits (auth.constants.spec.ts). At least 1 (checked by
 * the type): `issue` keeps the newest `EMAIL_TOKEN_MAX_VALID - 1`, and Postgres refuses `limit -1`.
 */
export const EMAIL_TOKEN_MAX_VALID = atLeastOne(3);

/** Expired `email_tokens` rows are deleted at boot and then every hour (tokens live 60 min to 48 h). */
export const EMAIL_TOKEN_PURGE_EVERY_MS = 60 * 60_000;

/**
 * Load statuses that block the account deletion, per role (decision 7 of plan 0008): the shipper
 * until the load is closed or its Pix expired, the driver while linked or tracking. Each value is
 * tested against `loads.status` (auth.constants.spec.ts) and blocks in account-deletion.int-spec.ts.
 */
export const ACTIVE_LOAD_STATUSES_BY_ROLE = {
  shipper: ACCOUNT_DELETION_BLOCKING_STATUSES,
  driver: ["linked", "tracking"],
} as const satisfies Record<UserRole, readonly AccountDeletionBlockingStatus[]>;
