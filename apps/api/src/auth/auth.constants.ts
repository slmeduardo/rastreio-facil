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
 * two email scopes. Signup: every attempt counts.
 */
export const THROTTLE_RULES = {
  login_ip: { kind: "ip", limit: 50, windowMinutes: 15 },
  login_email_ip: { kind: "email_ip", limit: 10, windowMinutes: 15 },
  login_email: { kind: "email", limit: 100, windowMinutes: 60 },
  signup_ip: { kind: "ip", limit: 30, windowMinutes: 60 },
} as const satisfies Record<string, ThrottleRule>;

export type ThrottleScope = keyof typeof THROTTLE_RULES;

/** Expired `auth_throttles` rows are deleted at boot and then every 10 minutes. */
export const THROTTLE_PURGE_EVERY_MS = 10 * 60_000;
