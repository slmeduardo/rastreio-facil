import { z } from "zod";
import { emailSchema, opaqueTokenSchema, PASSWORD_MAX_LENGTH, userRoleSchema } from "./auth.ts";
import { shipperCreditsSchema } from "./credits.ts";
import { appPlatformSchema } from "./device.ts";
import { loadPlaceSchema, loadTimelineEventSchema } from "./load.ts";
import { PIX_KEY_TYPES, WITHDRAWAL_STATUSES, walletEntrySchema } from "./wallet.ts";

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

/** Body of `POST /admin/users/search`: an exact email (case-insensitive) or a user id (uuid). */
export const adminUserSearchRequestSchema = z.object({
  query: z.string().trim().min(3).max(254),
});
export type AdminUserSearchRequest = z.infer<typeof adminUserSearchRequestSchema>;

/** A request that only carries the mandatory audit reason of a sensitive admin action. */
export const adminReasonRequestSchema = z.object({ reason: z.string() });
export type AdminReasonRequest = z.infer<typeof adminReasonRequestSchema>;

export const adminRevealFields = ["email", "cpf", "pixKey"] as const;
export const adminRevealFieldSchema = z.enum(adminRevealFields);
export type AdminRevealField = z.infer<typeof adminRevealFieldSchema>;

export const adminRevealRequestSchema = z.object({
  field: adminRevealFieldSchema,
  reason: z.string(),
});
export type AdminRevealRequest = z.infer<typeof adminRevealRequestSchema>;

export const adminFraudFlagKinds = [
  "mocked_location",
  "fast_receipt",
  "short_trip",
  "repeated_pair",
  "many_releases",
  "shared_device",
] as const;
export const adminFraudFlagKindSchema = z.enum(adminFraudFlagKinds);
export type AdminFraudFlagKind = z.infer<typeof adminFraudFlagKindSchema>;

export const adminFraudFlagsQuerySchema = z.object({
  kind: adminFraudFlagKindSchema.optional(),
});
export type AdminFraudFlagsQuery = z.infer<typeof adminFraudFlagsQuerySchema>;

/** A user row as the support panel lists it: the email is always masked. */
export const adminUserSummarySchema = z.strictObject({
  id: z.uuid(),
  role: userRoleSchema,
  name: z.string().nullable(),
  email: z.string(),
  createdAt: z.string(),
  deletedAt: z.string().nullable(),
  bannedAt: z.string().nullable(),
});
export type AdminUserSummary = z.infer<typeof adminUserSummarySchema>;

export const adminUserSearchResponseSchema = z.strictObject({
  users: z.array(adminUserSummarySchema),
});
export type AdminUserSearchResponse = z.infer<typeof adminUserSearchResponseSchema>;

export const adminUserDetailSchema = z.strictObject({
  id: z.uuid(),
  role: userRoleSchema,
  name: z.string().nullable(),
  email: z.string(),
  createdAt: z.string(),
  deletedAt: z.string().nullable(),
  bannedAt: z.string().nullable(),
  banReason: z.string().nullable(),
});
export type AdminUserDetail = z.infer<typeof adminUserDetailSchema>;

/** Driver CPF and Pix key, always masked until `POST /admin/users/:id/reveal`. */
export const adminPayoutProfileSchema = z
  .strictObject({
    cpf: z.string(),
    pixKeyType: z.enum(PIX_KEY_TYPES).nullable(),
    pixKey: z.string().nullable(),
  })
  .nullable();
export type AdminPayoutProfile = z.infer<typeof adminPayoutProfileSchema>;

export const adminLoadStatusSchema = z.enum([
  "awaiting_payment",
  "payment_expired",
  "paid",
  "linked",
  "tracking",
  "closed",
]);
export type AdminLoadStatus = z.infer<typeof adminLoadStatusSchema>;

export const adminLoadOutcomeSchema = z.enum([
  "completed",
  "cancelled",
  "code_expired",
  "low_coverage",
  "unproven_delivery",
]);
export type AdminLoadOutcome = z.infer<typeof adminLoadOutcomeSchema>;

export const adminLoadSummarySchema = z.strictObject({
  id: z.uuid(),
  name: z.string().nullable(),
  status: adminLoadStatusSchema,
  outcome: adminLoadOutcomeSchema.nullable(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  pickup: loadPlaceSchema,
  dropoff: loadPlaceSchema,
});
export type AdminLoadSummary = z.infer<typeof adminLoadSummarySchema>;

export const adminWalletSchema = z.strictObject({
  availableCents: z.int().nonnegative(),
  pendingCents: z.int().nonnegative(),
  expectedCents: z.int().nonnegative(),
  emailVerified: z.boolean(),
  blockedUntil: z.string().nullable(),
  feeCents: z.int().nonnegative(),
  entries: z.array(walletEntrySchema),
  withdrawals: z.array(
    z.strictObject({
      id: z.uuid(),
      amountCents: z.int(),
      feeCents: z.int().nonnegative(),
      status: z.enum(WITHDRAWAL_STATUSES),
      createdAt: z.string(),
      settledAt: z.string().nullable(),
    }),
  ),
});
export type AdminWallet = z.infer<typeof adminWalletSchema>;

export const adminFraudFlagSchema = z.strictObject({
  id: z.uuid(),
  kind: adminFraudFlagKindSchema,
  dedupeKey: z.string(),
  loadId: z.uuid().nullable(),
  userId: z.uuid().nullable(),
  userEmail: z.string().nullable(),
  otherUserId: z.uuid().nullable(),
  otherUserEmail: z.string().nullable(),
  /** Masked e-mails of every account involved (for `shared_device`, all accounts in `details`). */
  involvedEmails: z.array(z.string()),
  details: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])),
  createdAt: z.string(),
});
export type AdminFraudFlag = z.infer<typeof adminFraudFlagSchema>;

export const adminUserDeviceSchema = z.strictObject({
  installationIdShort: z.string().length(8),
  platform: appPlatformSchema.nullable(),
  osVersion: z.string().nullable(),
  appVersion: z.string().nullable(),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  banned: z.boolean(),
});
export type AdminUserDevice = z.infer<typeof adminUserDeviceSchema>;

export const adminUserDetailResponseSchema = z.strictObject({
  user: adminUserDetailSchema,
  payout: adminPayoutProfileSchema,
  loads: z.array(adminLoadSummarySchema),
  wallet: adminWalletSchema.nullable(),
  credit: shipperCreditsSchema.nullable(),
  devices: z.array(adminUserDeviceSchema),
  fraudFlags: z.array(adminFraudFlagSchema),
});
export type AdminUserDetailResponse = z.infer<typeof adminUserDetailResponseSchema>;

export const adminLoadActorSchema = z.strictObject({
  id: z.uuid(),
  email: z.string(),
});
export type AdminLoadActor = z.infer<typeof adminLoadActorSchema>;

export const adminAddressEditSchema = z.strictObject({
  field: z.enum(["pickup", "dropoff"]),
  from: loadPlaceSchema,
  to: loadPlaceSchema,
  at: z.string(),
});
export type AdminAddressEdit = z.infer<typeof adminAddressEditSchema>;

export const adminReceiptMetadataSchema = z.strictObject({
  takenAt: z.string(),
  isMocked: z.boolean(),
  sizeBytes: z.int().positive(),
  photoDeletedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminReceiptMetadata = z.infer<typeof adminReceiptMetadataSchema>;

export const adminCoverageSchema = z.strictObject({
  coveragePercent: z.int().min(0).max(100).nullable(),
  pointCount: z.int().nonnegative(),
  mockedCount: z.int().nonnegative(),
  firstRecordedAt: z.string().nullable(),
  lastRecordedAt: z.string().nullable(),
  distanceMeters: z.int().nonnegative().nullable(),
  source: z.enum(["points", "summary"]).nullable(),
});
export type AdminCoverage = z.infer<typeof adminCoverageSchema>;

export const adminPixChargeSchema = z.strictObject({
  status: z.enum(["creating", "pending", "paid", "expired", "failed"]),
  provider: z.string(),
  providerChargeId: z.string().nullable(),
  baseCents: z.int(),
  feeCents: z.int(),
  totalCents: z.int(),
  expiresAt: z.string(),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminPixCharge = z.infer<typeof adminPixChargeSchema>;

export const adminPixPaymentSchema = z.strictObject({
  endToEndId: z.string(),
  amountCents: z.int(),
  disposition: z.enum(["applied", "late", "duplicate", "amount_mismatch"]),
  paidAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminPixPayment = z.infer<typeof adminPixPaymentSchema>;

export const adminPixReversalSchema = z.strictObject({
  endToEndId: z.string(),
  amountCents: z.int(),
  reason: z.enum(["med", "refund"]),
  origin: z.enum(["webhook", "support"]),
  createdAt: z.string(),
});
export type AdminPixReversal = z.infer<typeof adminPixReversalSchema>;

/** Pix charge, payments and reversals of a load, only read by support (part 25). */
export const adminPixSchema = z.strictObject({
  charge: adminPixChargeSchema,
  payments: z.array(adminPixPaymentSchema),
  reversals: z.array(adminPixReversalSchema),
  returned: z.boolean(),
  unreturnedExtraCents: z.int().nonnegative(),
  medAmbiguous: z.boolean(),
});
export type AdminPix = z.infer<typeof adminPixSchema>;

export const adminLoadDetailResponseSchema = z.strictObject({
  load: z.strictObject({
    id: z.uuid(),
    name: z.string().nullable(),
    status: adminLoadStatusSchema,
    outcome: adminLoadOutcomeSchema.nullable(),
    createdAt: z.string(),
    paidAt: z.string().nullable(),
    trackingStartedAt: z.string().nullable(),
    closedAt: z.string().nullable(),
    closedBy: z.enum(["receipt", "shipper"]).nullable(),
    priceCents: z.int(),
    driverRewardCents: z.int(),
    platformShareCents: z.int(),
    creditAppliedCents: z.int(),
    pickup: loadPlaceSchema,
    dropoff: loadPlaceSchema,
  }),
  shipper: adminLoadActorSchema,
  driver: adminLoadActorSchema.nullable(),
  timeline: z.array(loadTimelineEventSchema),
  pix: adminPixSchema.nullable(),
  coverage: adminCoverageSchema,
  addressEdits: z.array(adminAddressEditSchema),
  receipt: adminReceiptMetadataSchema.nullable(),
  fraudFlags: z.array(adminFraudFlagSchema),
});
export type AdminLoadDetailResponse = z.infer<typeof adminLoadDetailResponseSchema>;

export const adminLoadPointsResponseSchema = z.strictObject({
  points: z.array(
    z.strictObject({
      recordedAt: z.string(),
      lat: z.number(),
      lng: z.number(),
      accuracyMeters: z.number().nullable(),
      isMocked: z.boolean(),
    }),
  ),
  summary: z
    .strictObject({
      pointCount: z.int().nonnegative(),
      mockedCount: z.int().nonnegative(),
      firstRecordedAt: z.string(),
      lastRecordedAt: z.string(),
      distanceMeters: z.int().nonnegative(),
      path: z.array(z.tuple([z.number(), z.number()])),
      createdAt: z.string(),
    })
    .nullable(),
});
export type AdminLoadPointsResponse = z.infer<typeof adminLoadPointsResponseSchema>;

/** Same shape as the shipper's receipt route plus the exact photo position (reason is logged). */
export const adminReceiptResponseSchema = z.strictObject({
  takenAt: z.string(),
  photoBase64: z.string().min(1),
  lat: z.number(),
  lng: z.number(),
});
export type AdminReceiptResponse = z.infer<typeof adminReceiptResponseSchema>;

export const adminRevealResponseSchema = z.strictObject({
  field: adminRevealFieldSchema,
  value: z.string(),
});
export type AdminRevealResponse = z.infer<typeof adminRevealResponseSchema>;

export const adminBanResponseSchema = z.strictObject({
  bannedAt: z.string(),
  banReason: z.string(),
});
export type AdminBanResponse = z.infer<typeof adminBanResponseSchema>;

/** `POST /admin/users/:id/devices/:shortId/unban`: the time the device ban lift was recorded. */
export const adminUnbanDeviceResponseSchema = z.strictObject({
  liftedAt: z.string(),
});
export type AdminUnbanDeviceResponse = z.infer<typeof adminUnbanDeviceResponseSchema>;

/** First 8 hex characters of the installation id, as shown in the panel (`devices`). */
export const ADMIN_DEVICE_SHORT_ID_PATTERN = /^[0-9a-f]{8}$/i;
export const adminDeviceShortIdSchema = z
  .string()
  .regex(ADMIN_DEVICE_SHORT_ID_PATTERN)
  .transform((value) => value.toLowerCase());

export const adminPasswordResetResponseSchema = z.strictObject({
  sent: z.literal(true),
});
export type AdminPasswordResetResponse = z.infer<typeof adminPasswordResetResponseSchema>;

export const adminFraudFlagsResponseSchema = z.strictObject({
  flags: z.array(adminFraudFlagSchema),
});
export type AdminFraudFlagsResponse = z.infer<typeof adminFraudFlagsResponseSchema>;

export const adminCashReconciliationSchema = z.strictObject({
  id: z.uuid(),
  ranAt: z.string(),
  providerBalanceCents: z.int(),
  shipperCreditsCents: z.int().nonnegative(),
  activeRewardsCents: z.int().nonnegative(),
  pendingCreditCents: z.int().nonnegative(),
  driverBalancesCents: z.int().nonnegative(),
  withdrawalsInFlightCents: z.int().nonnegative(),
  reserveFundCents: z.int().nonnegative(),
  creditMismatches: z.int().nonnegative(),
  shortfallCents: z.int().nonnegative(),
  ok: z.boolean(),
});
export type AdminCashReconciliation = z.infer<typeof adminCashReconciliationSchema>;

export const adminCashReconciliationsResponseSchema = z.strictObject({
  reconciliations: z.array(adminCashReconciliationSchema),
});
export type AdminCashReconciliationsResponse = z.infer<
  typeof adminCashReconciliationsResponseSchema
>;
