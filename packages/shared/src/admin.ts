import { z } from "zod";
import { emailSchema, opaqueTokenSchema, PASSWORD_MAX_LENGTH } from "./auth.ts";

/** Support panel roles (part 12; same list as ADMIN_ROLES in apps/api/src/db/schema.ts). */
export const ADMIN_ROLES = ["superadmin", "support"] as const;
export const adminRoleSchema = z.enum(ADMIN_ROLES);
export type AdminRole = z.infer<typeof adminRoleSchema>;

/** `POST /admin/login`: always answers `200 { challengeId }` (even for unknown email or wrong password). */
export const adminLoginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type AdminLoginRequest = z.infer<typeof adminLoginRequestSchema>;

export const adminLoginResponseSchema = z.strictObject({ challengeId: z.uuid() });
export type AdminLoginResponse = z.infer<typeof adminLoginResponseSchema>;

export const ADMIN_CODE_PATTERN = /^\d{6}$/;

/** `POST /admin/login/verify`: the emailed 6-digit code for the challenge. */
export const adminLoginVerifyRequestSchema = z.object({
  challengeId: z.uuid(),
  code: z.string().regex(ADMIN_CODE_PATTERN),
});
export type AdminLoginVerifyRequest = z.infer<typeof adminLoginVerifyRequestSchema>;

export const adminSchema = z.strictObject({
  email: emailSchema,
  role: adminRoleSchema,
});
export type Admin = z.infer<typeof adminSchema>;

/** `POST /admin/login/verify` success: the opaque admin token and who signed in. */
export const adminVerifyResponseSchema = z.strictObject({
  token: opaqueTokenSchema,
  admin: adminSchema,
});
export type AdminVerifyResponse = z.infer<typeof adminVerifyResponseSchema>;

/** One append-only audit row (`admin_actions`); `at` is an ISO timestamp. */
export const adminActionSchema = z.strictObject({
  id: z.uuid(),
  adminId: z.uuid(),
  at: z.string(),
  ip: z.string(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetId: z.string().nullable(),
  reason: z.string().nullable(),
  before: z.unknown(),
  after: z.unknown(),
});
export type AdminAction = z.infer<typeof adminActionSchema>;

/** `GET /admin/actions`: the latest 100 actions, newest first. */
export const adminActionsResponseSchema = z.strictObject({
  actions: z.array(adminActionSchema),
});
export type AdminActionsResponse = z.infer<typeof adminActionsResponseSchema>;
