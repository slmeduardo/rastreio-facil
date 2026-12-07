import { z } from "zod";
import { ACCOUNT_DELETION_BLOCKING_STATUSES, type AccountDeletionBlockingStatus } from "./auth.ts";

/**
 * Stable error codes returned by every API error response. The app translates them to pt-BR.
 * Later plans append codes here (0006 and 0025 append theirs).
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
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Codes that carry a field besides `code`. */
type CodeWithFields = "invalid_body" | "active_load";

/**
 * Only two codes carry more than `code`: `invalid_body` has `fields` (the paths of the invalid
 * fields, never their values), and `active_load` (`409` of the account deletion, plan 0008) has the
 * `loadStatus` that blocks it.
 */
export type ApiError =
  | { code: "invalid_body"; fields: string[] }
  | { code: "active_load"; loadStatus: AccountDeletionBlockingStatus }
  | { code: Exclude<ApiErrorCode, CodeWithFields> };

const OTHER_CODES = API_ERROR_CODES.filter(
  (code): code is Exclude<ApiErrorCode, CodeWithFields> =>
    code !== "invalid_body" && code !== "active_load",
);

/** Strict: nothing besides `code` and its own field. Used by the API filter, the tests and the app. */
export const apiErrorSchema: z.ZodType<ApiError> = z.discriminatedUnion("code", [
  z.strictObject({ code: z.literal("invalid_body"), fields: z.array(z.string()) }),
  z.strictObject({
    code: z.literal("active_load"),
    loadStatus: z.enum(ACCOUNT_DELETION_BLOCKING_STATUSES),
  }),
  z.strictObject({ code: z.enum(OTHER_CODES) }),
]);
