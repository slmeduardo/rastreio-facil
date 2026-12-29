import { z } from "zod";
import { ACCOUNT_DELETION_BLOCKING_STATUSES, type AccountDeletionBlockingStatus } from "./auth.ts";

/**
 * Stable error codes returned by every API error response. The app translates them to pt-BR.
 * Later plans append codes here (0006, 0025 and the driver screens part append theirs).
 */
export const API_ERROR_CODES = [
  "invalid_body",
  "email_taken",
  "terms_outdated",
  "invalid_credentials",
  "unauthorized",
  "forbidden",
  "not_found",
  "payload_too_large",
  "bad_request",
  "too_many_attempts",
  "invalid_token",
  "service_unavailable",
  "internal_error",
  "active_load",
  "pix_unavailable",
  "quote_changed",
  "too_many_pending_loads",
  "invalid_code",
  "driver_has_active_load",
  "load_not_cancellable",
  "swap_not_allowed",
  "addresses_locked",
  "address_edits_exhausted",
  "balance_not_acknowledged",
  "consent_outdated",
  "receipt_too_far",
  "invalid_receipt",
  "load_not_closable",
  "email_not_verified",
  "pix_key_required",
  "withdrawal_blocked",
  "withdrawals_paused",
  "account_banned",
  "cpf_banned",
  "insufficient_balance",
  "withdrawal_pending",
  "cpf_in_use",
  "cpf_locked",
  "not_tracking",
  "receipt_expired",
  "admin_forbidden",
  "already_banned",
  "account_unavailable",
  "cpf_has_withdrawals",
  "closing_amount_mismatch",
  "wallet_balance",
  "money_request_not_pending",
  "money_request_self_approval",
  "money_request_too_early",
  "money_request_invalid_target",
  "money_request_duplicate",
  "provider_unavailable",
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Codes that carry a field besides `code`. */
type CodeWithFields =
  | "invalid_body"
  | "active_load"
  | "balance_not_acknowledged"
  | "wallet_balance";

/**
 * Only four codes carry more than `code`: `invalid_body` has `fields` (the paths of the invalid
 * fields, never their values); the `409`s of the account deletion have the `loadStatus` that blocks
 * it (`active_load`), the credit that would be lost (`balance_not_acknowledged`) or the driver
 * wallet balance that must be withdrawn first (`wallet_balance`).
 */
export type ApiError =
  | { code: "invalid_body"; fields: string[] }
  | { code: "active_load"; loadStatus: AccountDeletionBlockingStatus }
  | { code: "balance_not_acknowledged"; balanceCents: number }
  | {
      code: "wallet_balance";
      availableCents: number;
      pendingCents: number;
      releasesAt: string | null;
    }
  | { code: Exclude<ApiErrorCode, CodeWithFields> };

const OTHER_CODES = API_ERROR_CODES.filter(
  (code): code is Exclude<ApiErrorCode, CodeWithFields> =>
    code !== "invalid_body" &&
    code !== "active_load" &&
    code !== "balance_not_acknowledged" &&
    code !== "wallet_balance",
);

/** Strict: nothing besides `code` and its own field. Used by the API filter, the tests and the app. */
export const apiErrorSchema: z.ZodType<ApiError> = z.discriminatedUnion("code", [
  z.strictObject({ code: z.literal("invalid_body"), fields: z.array(z.string()) }),
  z.strictObject({
    code: z.literal("active_load"),
    loadStatus: z.enum(ACCOUNT_DELETION_BLOCKING_STATUSES),
  }),
  z.strictObject({
    code: z.literal("balance_not_acknowledged"),
    balanceCents: z.int().positive(),
  }),
  z.strictObject({
    code: z.literal("wallet_balance"),
    availableCents: z.int().nonnegative(),
    pendingCents: z.int().nonnegative(),
    releasesAt: z.string().nullable(),
  }),
  z.strictObject({ code: z.enum(OTHER_CODES) }),
]);
