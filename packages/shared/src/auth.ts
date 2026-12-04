import { z } from "zod";

/** NIST SP 800-63B: length matters, composition rules do not. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Same limit as the `terms_acceptances_version_length` check in apps/api/src/db/schema.ts. */
export const TERMS_VERSION_MAX_LENGTH = 32;

/**
 * Version of the terms of use and privacy policy shown at signup (section 13). Both documents share
 * one version. `"draft"` until plan 0015 publishes the text: the API refuses to run in production
 * with it.
 */
export const CURRENT_TERMS_VERSION = "draft";

const EMAIL_MAX_LENGTH = 254;

/**
 * Trimmed and lowercased. Printable ASCII only, so JS `toLowerCase()` and Postgres `lower()` (check
 * `users_email_lowercase`) always agree. Internationalized emails are a conscious restriction
 * (docs/STACK.md).
 */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(
    z
      .email()
      .max(EMAIL_MAX_LENGTH)
      .regex(/^[\x21-\x7E]+$/),
  );

/** Signup password: no trim, no composition rules. */
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

/** Same list as USER_ROLES in apps/api/src/db/schema.ts (the db int-spec compares both). */
export const userRoleSchema = z.enum(["shipper", "driver"]);
export type UserRole = z.infer<typeof userRoleSchema>;

/** Login does not apply the signup minimum: existing accounts keep working if the rule changes. */
export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const signupRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  role: userRoleSchema,
  acceptedTermsVersion: z.string().min(1).max(TERMS_VERSION_MAX_LENGTH),
});
export type SignupRequest = z.infer<typeof signupRequestSchema>;

export const authUserSchema = z.object({
  id: z.uuid(),
  email: emailSchema,
  role: userRoleSchema,
  emailVerified: z.boolean(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

export const authResponseSchema = z.object({ token: z.string(), user: authUserSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const meResponseSchema = z.object({ user: authUserSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;
