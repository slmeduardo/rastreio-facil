import { z } from "zod";
import { loadPlaceSchema } from "./load.ts";

/** NIST SP 800-63B: length matters, composition rules do not. Minimum 10 since ADR 0055. */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * Account name (rule 3, ADR 0051): NFC, trimmed, single spaces, 1 to 60 code points, at least one
 * letter, no control, format (bidi, zero-width), surrogate, private-use, line or paragraph
 * separators. Does not require a single word ("Ana Paula" is valid).
 */
export const NAME_MAX_LENGTH = 60;
const NAME_FORBIDDEN_PATTERN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}]/u;
const NAME_LETTER_PATTERN = /\p{L}/u;
export const nameSchema = z
  .string()
  .overwrite((value) => value.normalize("NFC"))
  .refine((value) => !NAME_FORBIDDEN_PATTERN.test(value))
  .overwrite((value) => value.replace(/\s+/g, " ").trim())
  .min(1)
  .max(NAME_MAX_LENGTH)
  .refine((value) => NAME_LETTER_PATTERN.test(value));

/** Same limit as the `terms_acceptances_version_length` check in apps/api/src/db/schema.ts. */
export const TERMS_VERSION_MAX_LENGTH = 32;

/**
 * Version of the terms of use and privacy policy shown at signup (section 13). Both documents share
 * one version. `"draft"` until plan 0032 publishes the text: the API refuses to run in production
 * with it.
 */
export const CURRENT_TERMS_VERSION = "draft";

const EMAIL_MAX_LENGTH = 254;

/**
 * Trimmed and lowercased. Printable ASCII only, so JS `toLowerCase()` and Postgres `lower()` (check
 * `users_email_lowercase`) always agree. Internationalized emails are a conscious restriction
 * (docs/architecture/auth.md).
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
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  role: userRoleSchema,
  acceptedTermsVersion: z.string().min(1).max(TERMS_VERSION_MAX_LENGTH),
});
export type SignupRequest = z.infer<typeof signupRequestSchema>;

/**
 * Opaque token issued by the API: 32 random bytes in base64url, always 43 characters. Same format
 * for sessions (apps/api/src/auth/session-token.ts) and for the links sent by email.
 */
export const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const opaqueTokenSchema = z.string().regex(OPAQUE_TOKEN_PATTERN);

/**
 * Token of a link sent by email (`#token=` of the link). A link cut by the email client gives
 * `400 invalid_body` with `fields: ["token"]`. Compatibility aliases of the opaque token format.
 */
export const EMAIL_TOKEN_PATTERN = OPAQUE_TOKEN_PATTERN;
export const emailTokenSchema = opaqueTokenSchema;

export const passwordResetRequestSchema = z.object({ email: emailSchema });
export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

/** The new password follows the signup rules, not the login ones. Answered with `AuthResponse`. */
export const passwordResetConfirmSchema = z.object({
  token: emailTokenSchema,
  password: passwordSchema,
});
export type PasswordResetConfirm = z.infer<typeof passwordResetConfirmSchema>;

/** Email verification by link (plan 0006): only the token; answered with `204`. */
export const emailVerificationConfirmSchema = z.object({ token: emailTokenSchema });
export type EmailVerificationConfirm = z.infer<typeof emailVerificationConfirmSchema>;

/**
 * Account deletion (plan 0008): the current password, with the login rules (not the signup ones), so
 * an old account can always leave. Answered with `204`.
 */
export const accountDeletionRequestSchema = z.object({
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
  /** Required to delete an account with credit, which is then lost (section 3). */
  acknowledgeBalanceLoss: z.boolean().optional(),
});
export type AccountDeletionRequest = z.infer<typeof accountDeletionRequestSchema>;

/**
 * Load statuses that block the account deletion (`409 active_load`, decision 7 of plan 0008): the
 * app picks the text and the action by role and status. A shipper is blocked by all of them, a
 * driver only by `linked` and `tracking`.
 */
export const ACCOUNT_DELETION_BLOCKING_STATUSES = [
  "awaiting_payment",
  "paid",
  "linked",
  "tracking",
] as const;
export type AccountDeletionBlockingStatus = (typeof ACCOUNT_DELETION_BLOCKING_STATUSES)[number];

export const authUserSchema = z.object({
  id: z.uuid(),
  name: z.string().nullable().default(null),
  email: emailSchema,
  role: userRoleSchema,
  emailVerified: z.boolean(),
  /** E-mail notifications of load events (part 08); older stored sessions default to on. */
  notifyByEmail: z.boolean().default(true),
});
export type AuthUser = z.infer<typeof authUserSchema>;

/** `PATCH /auth/me` (ADR 0056): same rules as the signup name. Answered with `MeResponse`. */
export const updateNameRequestSchema = z.object({ name: nameSchema });
export type UpdateNameRequest = z.infer<typeof updateNameRequestSchema>;

/** `PATCH /auth/account/notifications` (part 08): e-mail notifications preference. Answered with `AuthUser`. */
export const updateNotificationPreferenceRequestSchema = z.object({ notifyByEmail: z.boolean() });
export type UpdateNotificationPreferenceRequest = z.infer<
  typeof updateNotificationPreferenceRequestSchema
>;

export const authResponseSchema = z.object({ token: opaqueTokenSchema, user: authUserSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const meResponseSchema = z.object({ user: authUserSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;

const exportedAddressEditSchema = z.strictObject({
  field: z.enum(["pickup", "dropoff"]),
  from: loadPlaceSchema,
  to: loadPlaceSchema,
  at: z.string(),
});

const exportedFullLoadSchema = z.strictObject({
  id: z.uuid(),
  name: z.string().nullable(),
  status: z.string(),
  outcome: z.string().nullable(),
  pickup: loadPlaceSchema,
  dropoff: loadPlaceSchema,
  priceCents: z.int(),
  createdAt: z.string(),
  trackingStartedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  closedBy: z.string().nullable(),
  addressEdits: z.array(exportedAddressEditSchema),
  receipt: z
    .strictObject({
      takenAt: z.string(),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      photoDeletedAt: z.string().nullable(),
    })
    .nullable(),
  /** Only for the driver, and only what is still stored (rule 13). */
  points: z
    .array(
      z.strictObject({
        recordedAt: z.string(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      }),
    )
    .optional(),
});

/** A load the driver was released from: only the id and the link/release dates (part 22). */
const exportedReleasedLoadSchema = z.strictObject({
  id: z.uuid(),
  linkedAt: z.string(),
  releasedAt: z.string(),
});

export const exportedLoadSchema = z.union([exportedReleasedLoadSchema, exportedFullLoadSchema]);
export type ExportedLoad = z.infer<typeof exportedLoadSchema>;

const exportedDeviceSchema = z.strictObject({
  installationId: z.uuid(),
  platform: z.string().nullable(),
  osVersion: z.string().nullable(),
  appVersion: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
});
export type ExportedDevice = z.infer<typeof exportedDeviceSchema>;

/** `GET /auth/account/export`: everything the account holds about itself (plan 0010, rule 13). */
export const accountExportSchema = z.strictObject({
  exportedAt: z.string(),
  account: z.strictObject({
    id: z.uuid(),
    role: userRoleSchema,
    name: z.string().nullable(),
    email: emailSchema,
    createdAt: z.string(),
    emailVerifiedAt: z.string().nullable(),
    notifyByEmail: z.boolean(),
  }),
  consents: z.array(
    z.strictObject({
      kind: z.enum(["terms", "tracking"]),
      version: z.string(),
      at: z.string(),
    }),
  ),
  loads: z.array(exportedLoadSchema),
  devices: z.array(exportedDeviceSchema),
  payments: z
    .array(
      z.strictObject({
        loadId: z.uuid(),
        amountCents: z.int(),
        status: z.string(),
        createdAt: z.string(),
        paidAt: z.string().nullable(),
      }),
    )
    .optional(),
  credits: z
    .array(
      z.strictObject({
        amountCents: z.int(),
        reason: z.string(),
        at: z.string(),
      }),
    )
    .optional(),
  wallet: z
    .strictObject({
      entries: z.array(
        z.strictObject({
          kind: z.string(),
          amountCents: z.int(),
          at: z.string(),
        }),
      ),
      withdrawals: z.array(
        z.strictObject({
          amountCents: z.int(),
          status: z.string(),
          at: z.string(),
        }),
      ),
    })
    .optional(),
});
export type AccountExport = z.infer<typeof accountExportSchema>;
