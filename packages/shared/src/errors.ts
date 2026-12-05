import { z } from "zod";

/**
 * Stable error codes returned by every API error response. The app translates them to pt-BR.
 * Later plans append codes here (0006 and 0011 append theirs).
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
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

/** Only `invalid_body` carries `fields` (the paths of the invalid fields, never their values). */
export type ApiError =
  | { code: "invalid_body"; fields: string[] }
  | { code: Exclude<ApiErrorCode, "invalid_body"> };

const OTHER_CODES = API_ERROR_CODES.filter(
  (code): code is Exclude<ApiErrorCode, "invalid_body"> => code !== "invalid_body",
);

/** Strict: nothing besides `code` and `fields`. Used by the API filter, the tests and the app. */
export const apiErrorSchema: z.ZodType<ApiError> = z.discriminatedUnion("code", [
  z.strictObject({ code: z.literal("invalid_body"), fields: z.array(z.string()) }),
  z.strictObject({ code: z.enum(OTHER_CODES) }),
]);
