import { createHash } from "node:crypto";
import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import {
  type AdminBanResponse,
  type AdminCashReconciliationsResponse,
  type AdminFraudFlag,
  type AdminFraudFlagKind,
  type AdminFraudFlagsResponse,
  type AdminLoadDetailResponse,
  type AdminLoadPointsResponse,
  type AdminPasswordResetResponse,
  type AdminReceiptResponse,
  type AdminRevealField,
  type AdminRevealResponse,
  type AdminUnbanDeviceResponse,
  type AdminUserDetailResponse,
  type AdminUserSearchResponse,
  distanceMeters,
  emailSchema,
  RULES,
} from "@rastreio/shared";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  getTableColumns,
  inArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { BanService } from "../auth/ban.service.js";
import { DeviceService } from "../auth/device.service.js";
import { PasswordResetService } from "../auth/password-reset.service.js";
import { ThrottleService } from "../auth/throttle.service.js";
import { DatabaseService } from "../db/database.service.js";
import {
  cashReconciliations,
  deliveryReceipts,
  driverPayoutProfiles,
  fraudFlags,
  loadAddressEdits,
  loadCodes,
  loadOutcomeCorrections,
  loads,
  pixChargeReversals,
  pixCharges,
  pixPayments,
  routeSummaries,
  shipperCreditBalances,
  shipperCreditEntries,
  trackingPoints,
  users,
  withdrawals,
} from "../db/schema.js";
import { coveragePercent } from "../loads/coverage.js";
import { loadTimeline } from "../loads/load-timeline.js";
import { LoadsService } from "../loads/loads.service.js";
import { PixRecordsService } from "../payments/pix-records.service.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";
import { WalletService } from "../wallet/wallet.service.js";
import { AdminActionsService } from "./admin-actions.service.js";
import { maskAdminCpf, maskAdminEmail, maskAdminPixKey } from "./admin-masking.js";

const LIST_LIMIT = 100;
const USER_SEARCH_LIMIT = 20;
const LOADS_PER_USER_LIMIT = 100;

function notFound(): NotFoundException {
  const body = { code: "not_found" } as const;
  return new NotFoundException(body);
}

function conflict(
  code: "already_banned" | "account_unavailable" | "cpf_has_withdrawals",
): ConflictException {
  return new ConflictException({ code });
}

type FraudFlagRow = typeof fraudFlags.$inferSelect;

/**
 * Reads and sensitive actions of the support panel (part 12; AC-12.5 to AC-12.7). Personal data
 * (emails, CPF, Pix key) leaves masked unless `reveal` is called with a reason; every sensitive
 * action goes to the append-only `admin_actions` log, with a mandatory reason for mutating or
 * revealing actions. Never log the clear values, photos or coordinates.
 */
@Injectable()
export class AdminPanelService {
  constructor(
    private readonly database: DatabaseService,
    private readonly actions: AdminActionsService,
    private readonly loadsService: LoadsService,
    private readonly wallet: WalletService,
    private readonly shipperCredit: ShipperCreditService,
    private readonly pixRecords: PixRecordsService,
    private readonly bans: BanService,
    private readonly passwordReset: PasswordResetService,
    private readonly throttle: ThrottleService,
    private readonly devices: DeviceService,
  ) {}

  /**
   * `POST /admin/users/search`: exact email (case-insensitive) or user id (uuid) only, in the body
   * so the email never goes in a URL (part 22). No prefix matching, so the panel cannot be used to
   * reconstruct an address. At most 20 accounts (one in practice), newest
   * first, email always masked. Every search is logged as `search_users` with target `"email"` or
   * `"id"`, never the clear e-mail, and only a sha256 of the normalized query in `after`.
   */
  async searchUsers(adminId: string, ip: string, query: string): Promise<AdminUserSearchResponse> {
    const trimmed = query.trim();
    const db = this.database.db;
    const uuid = z.uuid().safeParse(trimmed);
    let targetId: "id" | "email";
    let normalized: string;
    let filter: SQL | undefined;
    if (uuid.success) {
      targetId = "id";
      normalized = trimmed.toLowerCase();
      filter = eq(users.id, normalized);
    } else {
      targetId = "email";
      const email = emailSchema.safeParse(trimmed);
      normalized = email.success ? email.data : trimmed.toLowerCase();
      filter = email.success ? eq(users.email, email.data) : undefined;
    }
    const rows =
      filter === undefined
        ? []
        : await db
            .select({
              id: users.id,
              role: users.role,
              name: users.name,
              email: users.email,
              createdAt: users.createdAt,
              deletedAt: users.deletedAt,
              bannedAt: users.bannedAt,
            })
            .from(users)
            .where(filter)
            .orderBy(desc(users.createdAt), desc(users.id))
            .limit(USER_SEARCH_LIMIT);
    await this.actions.record(db, {
      adminId,
      ip,
      action: "search_users",
      targetType: "query",
      targetId,
      reason: null,
      before: null,
      after: { querySha256: createHash("sha256").update(normalized).digest("hex") },
    });
    return {
      users: rows.map((row) => ({
        id: row.id,
        role: row.role,
        name: row.name,
        email: maskAdminEmail(row.email),
        createdAt: row.createdAt.toISOString(),
        deletedAt: row.deletedAt?.toISOString() ?? null,
        bannedAt: row.bannedAt?.toISOString() ?? null,
      })),
    };
  }

  /** One masked account with its loads, money, payout data (masked) and fraud flags; logs view_user. */
  async userDetail(adminId: string, ip: string, userId: string): Promise<AdminUserDetailResponse> {
    const db = this.database.db;
    const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) throw notFound();

    const [profile, loadRows, flagRows, deviceRows] = await Promise.all([
      db
        .select()
        .from(driverPayoutProfiles)
        .where(eq(driverPayoutProfiles.driverId, userId))
        .then((rows) => rows[0]),
      db
        .select({
          id: loads.id,
          name: loads.name,
          status: loads.status,
          outcome: loads.outcome,
          createdAt: loads.createdAt,
          closedAt: loads.closedAt,
          pickupAddress: loads.pickupAddress,
          pickupLat: loads.pickupLat,
          pickupLng: loads.pickupLng,
          dropoffAddress: loads.dropoffAddress,
          dropoffLat: loads.dropoffLat,
          dropoffLng: loads.dropoffLng,
        })
        .from(loads)
        .where(
          or(
            eq(loads.shipperId, userId),
            eq(loads.driverId, userId),
            exists(
              db
                .select({ one: sql`1` })
                .from(loadCodes)
                .where(and(eq(loadCodes.loadId, loads.id), eq(loadCodes.usedBy, userId))),
            ),
          ),
        )
        .orderBy(desc(loads.createdAt), desc(loads.id))
        .limit(LOADS_PER_USER_LIMIT),
      db
        .select()
        .from(fraudFlags)
        .where(
          or(
            eq(fraudFlags.userId, userId),
            eq(fraudFlags.otherUserId, userId),
            and(
              eq(fraudFlags.kind, "shared_device"),
              sql`${userId}::text = ANY(string_to_array(${fraudFlags.details} ->> 'userIds', ','))`,
            ),
          ),
        )
        .orderBy(desc(fraudFlags.createdAt), desc(fraudFlags.id))
        .limit(LIST_LIMIT),
      this.devices.listForUser(userId),
    ]);

    const payout =
      profile === undefined
        ? null
        : {
            cpf: maskAdminCpf(profile.cpf),
            pixKeyType: profile.pixKeyType,
            pixKey:
              profile.pixKey !== null && profile.pixKeyType !== null
                ? maskAdminPixKey(profile.pixKeyType, profile.pixKey)
                : null,
          };

    let wallet: AdminUserDetailResponse["wallet"] = null;
    if (user.role === "driver") {
      const [summary, withdrawalRows] = await Promise.all([
        this.wallet.read(userId),
        db
          .select({
            id: withdrawals.id,
            amountCents: withdrawals.amountCents,
            feeCents: withdrawals.feeCents,
            status: withdrawals.status,
            createdAt: withdrawals.createdAt,
            settledAt: withdrawals.settledAt,
          })
          .from(withdrawals)
          .where(eq(withdrawals.driverId, userId))
          .orderBy(desc(withdrawals.createdAt), desc(withdrawals.id))
          .limit(LIST_LIMIT),
      ]);
      wallet = {
        availableCents: summary.availableCents,
        pendingCents: summary.pendingCents,
        expectedCents: summary.expectedCents,
        emailVerified: summary.emailVerified,
        blockedUntil: summary.blockedUntil,
        feeCents: summary.feeCents,
        entries: summary.history,
        withdrawals: withdrawalRows.map((row) => ({
          id: row.id,
          amountCents: row.amountCents,
          feeCents: row.feeCents,
          status: row.status,
          createdAt: row.createdAt.toISOString(),
          settledAt: row.settledAt?.toISOString() ?? null,
        })),
      };
    }
    const credit = user.role === "shipper" ? await this.shipperCredit.credits(userId) : null;

    const result: AdminUserDetailResponse = {
      user: {
        id: user.id,
        role: user.role,
        name: user.name,
        email: maskAdminEmail(user.email),
        createdAt: user.createdAt.toISOString(),
        deletedAt: user.deletedAt?.toISOString() ?? null,
        bannedAt: user.bannedAt?.toISOString() ?? null,
        banReason: user.banReason,
      },
      payout,
      loads: loadRows.map((row) => ({
        id: row.id,
        name: row.name,
        status: row.status,
        outcome: row.outcome,
        createdAt: row.createdAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
        pickup: { address: row.pickupAddress, lat: row.pickupLat, lng: row.pickupLng },
        dropoff: { address: row.dropoffAddress, lat: row.dropoffLat, lng: row.dropoffLng },
      })),
      wallet,
      credit,
      devices: deviceRows.map((device) => ({
        installationIdShort: device.installationId.slice(0, 8),
        platform: device.platform,
        osVersion: device.osVersion,
        appVersion: device.appVersion,
        firstSeenAt: device.firstSeenAt.toISOString(),
        lastSeenAt: device.lastSeenAt.toISOString(),
        banned: device.banned,
      })),
      fraudFlags: await this.withMaskedEmails(flagRows),
    };

    await this.actions.record(db, {
      adminId,
      ip,
      action: "view_user",
      targetType: "user",
      targetId: userId,
      reason: null,
      before: null,
      after: null,
    });
    return result;
  }

  /** One load with timeline, Pix records, coverage numbers, receipt metadata, edits and flags; logs view_load. */
  async loadDetail(adminId: string, ip: string, loadId: string): Promise<AdminLoadDetailResponse> {
    const db = this.database.db;
    const [row] = await db
      .select({
        ...getTableColumns(loads),
        now: sql<number>`(extract(epoch from now()) * 1000)::float8`,
      })
      .from(loads)
      .where(eq(loads.id, loadId))
      .limit(1);
    if (!row) throw notFound();

    const [
      shipperAccount,
      driverAccount,
      codes,
      editRows,
      receipt,
      points,
      summary,
      flagRows,
      correction,
    ] = await Promise.all([
      db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(eq(users.id, row.shipperId))
        .then((accounts) => accounts[0]),
      row.driverId === null
        ? Promise.resolve(undefined)
        : db
            .select({ id: users.id, email: users.email })
            .from(users)
            .where(eq(users.id, row.driverId))
            .then((accounts) => accounts[0]),
      db
        .select({
          createdAt: loadCodes.createdAt,
          usedAt: loadCodes.usedAt,
          revokedAt: loadCodes.revokedAt,
        })
        .from(loadCodes)
        .where(eq(loadCodes.loadId, loadId))
        .orderBy(asc(loadCodes.createdAt), asc(loadCodes.id)),
      db
        .select()
        .from(loadAddressEdits)
        .where(eq(loadAddressEdits.loadId, loadId))
        .orderBy(asc(loadAddressEdits.createdAt), asc(loadAddressEdits.id)),
      db
        .select()
        .from(deliveryReceipts)
        .where(eq(deliveryReceipts.loadId, loadId))
        .then((rows) => rows[0]),
      db
        .select({
          recordedAt: trackingPoints.recordedAt,
          lat: trackingPoints.lat,
          lng: trackingPoints.lng,
          accuracyMeters: trackingPoints.accuracyMeters,
          isMocked: trackingPoints.isMocked,
        })
        .from(trackingPoints)
        .where(eq(trackingPoints.loadId, loadId))
        .orderBy(asc(trackingPoints.recordedAt)),
      db
        .select()
        .from(routeSummaries)
        .where(eq(routeSummaries.loadId, loadId))
        .then((rows) => rows[0]),
      db
        .select()
        .from(fraudFlags)
        .where(eq(fraudFlags.loadId, loadId))
        .orderBy(desc(fraudFlags.createdAt), desc(fraudFlags.id))
        .limit(LIST_LIMIT),
      db
        .select({ createdAt: loadOutcomeCorrections.createdAt })
        .from(loadOutcomeCorrections)
        .where(eq(loadOutcomeCorrections.loadId, loadId))
        .then((rows) => rows[0]),
    ]);

    if (!shipperAccount) throw new Error("shipper account missing");
    const timeline = loadTimeline({
      load: {
        createdAt: row.createdAt,
        paidAt: row.paidAt,
        trackingStartedAt: row.trackingStartedAt,
        shipperClosedAt: row.shipperClosedAt,
        closedAt: row.closedAt,
      },
      codes,
      addressEdits: editRows.map(({ createdAt }) => ({ createdAt })),
      receiptTakenAt: receipt?.takenAt ?? null,
      outcomeCorrectedAt: correction?.createdAt ?? null,
    });
    const moneyActions = await this.loadMoneyActions(row, loadId, correction !== undefined);

    let coveragePointCount = 0;
    let coverageMockedCount = 0;
    let firstRecordedAt: string | null = null;
    let lastRecordedAt: string | null = null;
    let distance: number | null = null;
    let source: "points" | "summary" | null = null;
    if (points.length > 0) {
      source = "points";
      coveragePointCount = points.length;
      coverageMockedCount = points.filter((point) => point.isMocked).length;
      firstRecordedAt = points[0]?.recordedAt.toISOString() ?? null;
      lastRecordedAt = points.at(-1)?.recordedAt.toISOString() ?? null;
      let meters = 0;
      for (let index = 1; index < points.length; index++) {
        const before = points[index - 1];
        const after = points[index];
        if (before && after) meters += distanceMeters(before, after);
      }
      distance = Math.round(meters);
    } else if (summary) {
      source = "summary";
      coveragePointCount = summary.pointCount;
      coverageMockedCount = summary.mockedCount;
      firstRecordedAt = summary.firstRecordedAt.toISOString();
      lastRecordedAt = summary.lastRecordedAt.toISOString();
      distance = summary.distanceMeters;
    }
    let coverage: number | null = row.coveragePercent;
    if (row.status === "tracking" && row.trackingStartedAt) {
      coverage = coveragePercent({
        startedAt: row.trackingStartedAt.getTime(),
        endedAt: Math.trunc(row.now),
        points: points.map((point) => ({
          at: point.recordedAt.getTime(),
          lat: point.lat,
          lng: point.lng,
        })),
        endPosition: null,
      });
    }

    const pix: AdminLoadDetailResponse["pix"] = await db.transaction(async (tx) => {
      const returned = await this.pixRecords.wasReturned(tx, loadId);
      const [charge] = await tx
        .select({
          id: pixCharges.id,
          status: pixCharges.status,
          provider: pixCharges.provider,
          providerChargeId: pixCharges.providerChargeId,
          baseCents: pixCharges.baseCents,
          feeCents: pixCharges.feeCents,
          totalCents: pixCharges.totalCents,
          expiresAt: pixCharges.expiresAt,
          paidAt: pixCharges.paidAt,
          createdAt: pixCharges.createdAt,
        })
        .from(pixCharges)
        .where(eq(pixCharges.loadId, loadId))
        .limit(1);
      if (charge === undefined) return null;
      const paymentRows = await tx
        .select({
          endToEndId: pixPayments.endToEndId,
          amountCents: pixPayments.amountCents,
          disposition: pixPayments.disposition,
          paidAt: pixPayments.paidAt,
          createdAt: pixPayments.createdAt,
        })
        .from(pixPayments)
        .where(eq(pixPayments.chargeId, charge.id))
        .orderBy(
          asc(pixPayments.createdAt),
          sql`case when ${pixPayments.disposition} = 'applied' then 0 else 1 end`,
          asc(pixPayments.id),
        );
      const reversalRows = await tx
        .select({
          endToEndId: pixChargeReversals.endToEndId,
          amountCents: pixChargeReversals.amountCents,
          reason: pixChargeReversals.reason,
          origin: pixChargeReversals.origin,
          paymentEndToEndId: pixChargeReversals.paymentEndToEndId,
          createdAt: pixChargeReversals.createdAt,
        })
        .from(pixChargeReversals)
        .where(eq(pixChargeReversals.chargeId, charge.id))
        .orderBy(asc(pixChargeReversals.createdAt), asc(pixChargeReversals.id));
      const supportRefunded = new Set(
        reversalRows
          .filter(
            (reversal) => reversal.origin === "support" && reversal.paymentEndToEndId !== null,
          )
          .map((reversal) => reversal.paymentEndToEndId),
      );

      const extraCents = paymentRows
        .filter((payment) => payment.disposition !== "applied")
        .reduce((sum, payment) => sum + payment.amountCents, 0);
      const hasExtra = paymentRows.some((payment) => payment.disposition !== "applied");
      const hasApplied = paymentRows.some((payment) => payment.disposition === "applied");
      const hasMed = reversalRows.some((reversal) => reversal.reason === "med");
      const resolvedCents = reversalRows
        .filter((reversal) => !hasApplied || reversal.reason !== "med")
        .reduce((sum, reversal) => sum + reversal.amountCents, 0);
      return {
        charge: {
          status: charge.status,
          provider: charge.provider,
          providerChargeId: charge.providerChargeId,
          baseCents: charge.baseCents,
          feeCents: charge.feeCents,
          totalCents: charge.totalCents,
          expiresAt: charge.expiresAt.toISOString(),
          paidAt: charge.paidAt?.toISOString() ?? null,
          createdAt: charge.createdAt.toISOString(),
        },
        payments: paymentRows.map((payment) => ({
          endToEndId: payment.endToEndId,
          amountCents: payment.amountCents,
          disposition: payment.disposition,
          paidAt: payment.paidAt?.toISOString() ?? null,
          createdAt: payment.createdAt.toISOString(),
          ...(supportRefunded.has(payment.endToEndId) && { refunded: true }),
        })),
        reversals: reversalRows.map((reversal) => ({
          endToEndId: reversal.endToEndId,
          amountCents: reversal.amountCents,
          reason: reversal.reason,
          origin: reversal.origin,
          createdAt: reversal.createdAt.toISOString(),
        })),
        returned,
        unreturnedExtraCents: Math.max(0, extraCents - resolvedCents),
        medAmbiguous: hasMed && hasExtra && hasApplied,
      };
    });

    const result: AdminLoadDetailResponse = {
      load: {
        id: row.id,
        name: row.name,
        status: row.status,
        outcome: row.outcome,
        createdAt: row.createdAt.toISOString(),
        paidAt: row.paidAt?.toISOString() ?? null,
        trackingStartedAt: row.trackingStartedAt?.toISOString() ?? null,
        closedAt: row.closedAt?.toISOString() ?? null,
        closedBy: row.closedBy,
        priceCents: row.priceCents,
        driverRewardCents: row.driverRewardCents,
        platformShareCents: row.platformShareCents,
        creditAppliedCents: row.creditAppliedCents,
        pickup: { address: row.pickupAddress, lat: row.pickupLat, lng: row.pickupLng },
        dropoff: { address: row.dropoffAddress, lat: row.dropoffLat, lng: row.dropoffLng },
      },
      shipper: { id: shipperAccount.id, email: maskAdminEmail(shipperAccount.email) },
      driver:
        row.driverId === null || driverAccount === undefined
          ? null
          : { id: driverAccount.id, email: maskAdminEmail(driverAccount.email) },
      timeline,
      pix,
      coverage: {
        coveragePercent: coverage,
        pointCount: coveragePointCount,
        mockedCount: coverageMockedCount,
        firstRecordedAt,
        lastRecordedAt,
        distanceMeters: distance,
        source,
      },
      addressEdits: editRows.map((edit) => ({
        field: edit.field,
        from: { address: edit.fromAddress, lat: edit.fromLat, lng: edit.fromLng },
        to: { address: edit.toAddress, lat: edit.toLat, lng: edit.toLng },
        at: edit.createdAt.toISOString(),
      })),
      receipt: receipt
        ? {
            takenAt: receipt.takenAt.toISOString(),
            isMocked: receipt.isMocked,
            sizeBytes: receipt.sizeBytes,
            photoDeletedAt: receipt.photoDeletedAt?.toISOString() ?? null,
            createdAt: receipt.createdAt.toISOString(),
          }
        : null,
      fraudFlags: await this.withMaskedEmails(flagRows),
      moneyActions,
    };

    await this.actions.record(db, {
      adminId,
      ip,
      action: "view_load",
      targetType: "load",
      targetId: loadId,
      reason: null,
      before: null,
      after: null,
    });
    return result;
  }

  /**
   * Raw tracking points, or the route summary once they were purged; logs view_points with reason.
   * Throttled per admin (60/hour).
   */
  async viewPoints(
    adminId: string,
    adminEmail: string,
    ip: string,
    loadId: string,
    reason: string | null | undefined,
  ): Promise<AdminLoadPointsResponse> {
    const trimmed = this.actions.requireReason(reason);
    await this.throttle.hit("admin_view_points_email", { email: adminEmail, ip });
    const db = this.database.db;
    const [load] = await db
      .select({ id: loads.id })
      .from(loads)
      .where(eq(loads.id, loadId))
      .limit(1);
    if (!load) throw notFound();

    const points = await db
      .select({
        recordedAt: trackingPoints.recordedAt,
        lat: trackingPoints.lat,
        lng: trackingPoints.lng,
        accuracyMeters: trackingPoints.accuracyMeters,
        isMocked: trackingPoints.isMocked,
      })
      .from(trackingPoints)
      .where(eq(trackingPoints.loadId, loadId))
      .orderBy(asc(trackingPoints.recordedAt));
    const summary =
      points.length > 0
        ? undefined
        : await db
            .select()
            .from(routeSummaries)
            .where(eq(routeSummaries.loadId, loadId))
            .then((rows) => rows[0]);

    const source = points.length > 0 ? "points" : summary ? "summary" : "none";
    await this.actions.recordMutation(db, {
      adminId,
      ip,
      action: "view_points",
      targetType: "load",
      targetId: loadId,
      reason: trimmed,
      before: null,
      after: { source },
    });
    return {
      points: points.map((point) => ({
        recordedAt: point.recordedAt.toISOString(),
        lat: point.lat,
        lng: point.lng,
        accuracyMeters: point.accuracyMeters,
        isMocked: point.isMocked,
      })),
      summary: summary
        ? {
            pointCount: summary.pointCount,
            mockedCount: summary.mockedCount,
            firstRecordedAt: summary.firstRecordedAt.toISOString(),
            lastRecordedAt: summary.lastRecordedAt.toISOString(),
            distanceMeters: summary.distanceMeters,
            path: summary.path,
            createdAt: summary.createdAt.toISOString(),
          }
        : null,
    };
  }

  /**
   * The receipt photo and its exact position like the support route; logs view_receipt with
   * reason, never the photo or coordinates. Throttled per admin (60/hour).
   */
  async viewReceipt(
    adminId: string,
    adminEmail: string,
    ip: string,
    loadId: string,
    reason: string | null | undefined,
  ): Promise<AdminReceiptResponse> {
    const trimmed = this.actions.requireReason(reason);
    await this.throttle.hit("admin_view_receipt_email", { email: adminEmail, ip });
    const receipt = await this.loadsService.receiptForSupport(loadId);
    await this.actions.recordMutation(this.database.db, {
      adminId,
      ip,
      action: "view_receipt",
      targetType: "load",
      targetId: loadId,
      reason: trimmed,
      before: null,
      after: { takenAt: receipt.takenAt },
    });
    return receipt;
  }

  /**
   * Returns the clear value of one masked field, logged as `reveal_<field>` without the value.
   * Throttled per admin (30/hour); deleted accounts have no data to reveal.
   */
  async reveal(
    adminId: string,
    adminEmail: string,
    ip: string,
    userId: string,
    field: AdminRevealField,
    reason: string | null | undefined,
  ): Promise<AdminRevealResponse> {
    const trimmed = this.actions.requireReason(reason);
    await this.throttle.hit("admin_reveal_email", { email: adminEmail, ip });
    const db = this.database.db;
    const [user] = await db
      .select({ id: users.id, email: users.email, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw notFound();

    let value: string;
    if (field === "email") {
      value = user.email;
    } else {
      const [profile] = await db
        .select({
          cpf: driverPayoutProfiles.cpf,
          pixKeyType: driverPayoutProfiles.pixKeyType,
          pixKey: driverPayoutProfiles.pixKey,
        })
        .from(driverPayoutProfiles)
        .where(eq(driverPayoutProfiles.driverId, userId))
        .limit(1);
      if (!profile) throw notFound();
      if (field === "cpf") {
        value = profile.cpf;
      } else {
        if (profile.pixKey === null || profile.pixKeyType === null) throw notFound();
        value = profile.pixKey;
      }
    }

    await this.actions.recordMutation(db, {
      adminId,
      ip,
      action: `reveal_${field}`,
      targetType: "user",
      targetId: userId,
      reason: trimmed,
      before: null,
      after: { field },
    });
    return { field, value };
  }

  /**
   * Lifts a device ban of an account's device (superadmin only at the route): inserts the
   * append-only `installation_ban_lifts` row and records `unban_device` in `admin_actions`, both in
   * the same transaction. The panel only shows the 8-character short id; it never leaves the panel
   * (the audit logs the short id only). An unknown account/device is `404 not_found`.
   */
  async unbanDevice(
    adminId: string,
    ip: string,
    userId: string,
    installationIdShort: string,
    reason: string | null | undefined,
  ): Promise<AdminUnbanDeviceResponse> {
    const trimmed = this.actions.requireReason(reason);
    const shortId = installationIdShort.toLowerCase();
    const db = this.database.db;
    return db.transaction(async (tx) => {
      const installationId = await this.devices.findInstallationIdByShort(tx, userId, shortId);
      if (installationId === null) throw notFound();
      const liftedAt = await this.devices.liftInstallationBan(tx, installationId, adminId, trimmed);
      const liftedAtIso = liftedAt.toISOString();
      await this.actions.recordMutation(tx, {
        adminId,
        ip,
        action: "unban_device",
        targetType: "user",
        targetId: userId,
        reason: trimmed,
        before: { installationIdShort: shortId, banned: true },
        after: { installationIdShort: shortId, banned: false, liftedAt: liftedAtIso },
      });
      return { liftedAt: liftedAtIso };
    });
  }

  /**
   * Bans an account with a reason (superadmin only at the route) and records `ban_user` in the
   * same transaction. The row is locked with `FOR UPDATE`; a concurrent ban waits, sees it already
   * banned and gets `409 already_banned` without an extra record.
   */
  async ban(
    adminId: string,
    ip: string,
    userId: string,
    reason: string | null | undefined,
  ): Promise<AdminBanResponse> {
    const trimmed = this.actions.requireReason(reason);
    const db = this.database.db;
    return db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id, bannedAt: users.bannedAt, deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, userId))
        .for("update");
      if (!user) throw notFound();
      if (user.bannedAt !== null) throw conflict("already_banned");
      if (user.deletedAt !== null) throw conflict("account_unavailable");

      const changed = await this.bans.banInTx(tx, userId, trimmed);
      if (!changed) throw conflict("already_banned");
      const [updated] = await tx
        .select({ bannedAt: users.bannedAt, banReason: users.banReason })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!updated?.bannedAt || updated.banReason === null) {
        throw new Error("ban did not persist");
      }
      const bannedAt = updated.bannedAt.toISOString();
      await this.actions.recordMutation(tx, {
        adminId,
        ip,
        action: "ban_user",
        targetType: "user",
        targetId: userId,
        reason: trimmed,
        before: { bannedAt: null },
        after: { bannedAt, banReason: updated.banReason },
      });
      return { bannedAt, banReason: updated.banReason };
    });
  }

  /**
   * Releases the CPF and Pix key of a driver who never had a withdrawal (part 22; superadmin only
   * at the route): deletes the payout profile row and records `release_cpf` in `admin_actions`, in
   * the same transaction. A paid or processing withdrawal refuses with
   * `409 cpf_has_withdrawals`; an account that is not a driver with a payout profile is
   * `404 not_found`. The CPF is never stored in the audit log.
   */
  async releaseCpf(
    adminId: string,
    ip: string,
    userId: string,
    reason: string | null | undefined,
  ): Promise<void> {
    const trimmed = this.actions.requireReason(reason);
    const db = this.database.db;
    await db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id, role: users.role, deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, userId))
        .for("update");
      if (!user) throw notFound();
      if (user.role !== "driver" || user.deletedAt !== null) throw notFound();
      const [profile] = await tx
        .select({ driverId: driverPayoutProfiles.driverId })
        .from(driverPayoutProfiles)
        .where(eq(driverPayoutProfiles.driverId, userId))
        .for("update");
      if (!profile) throw notFound();
      // A failed withdrawal (e.g. the provider refused a CPF that is not the holder's) does not
      // keep the CPF; a paid or processing one does.
      const [withdrawal] = await tx
        .select({ id: withdrawals.id })
        .from(withdrawals)
        .where(
          and(
            eq(withdrawals.driverId, userId),
            inArray(withdrawals.status, ["paid", "processing"]),
          ),
        )
        .limit(1);
      if (withdrawal) throw conflict("cpf_has_withdrawals");
      await tx.delete(driverPayoutProfiles).where(eq(driverPayoutProfiles.driverId, userId));
      await this.actions.recordMutation(tx, {
        adminId,
        ip,
        action: "release_cpf",
        targetType: "user",
        targetId: userId,
        reason: trimmed,
        before: { hasPayoutProfile: true },
        after: { hasPayoutProfile: false },
      });
    });
  }

  /**
   * Sends the standard password reset link through the normal request path (per-email and IP
   * throttles included). The `send_password_reset` intent is recorded BEFORE the send; a throttled
   * or failed request keeps that record and the error goes back to the caller, without an extra
   * row (the record explains who asked and why). Deleted or banned accounts are unavailable.
   */
  async sendPasswordReset(
    adminId: string,
    ip: string,
    userId: string,
    reason: string | null | undefined,
  ): Promise<AdminPasswordResetResponse> {
    const trimmed = this.actions.requireReason(reason);
    const db = this.database.db;
    const [user] = await db
      .select({
        id: users.id,
        email: users.email,
        deletedAt: users.deletedAt,
        bannedAt: users.bannedAt,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) throw notFound();
    if (user.deletedAt !== null || user.bannedAt !== null) {
      throw conflict("account_unavailable");
    }

    await this.actions.recordMutation(db, {
      adminId,
      ip,
      action: "send_password_reset",
      targetType: "user",
      targetId: userId,
      reason: trimmed,
      before: null,
      after: null,
    });
    await this.passwordReset.request({ email: user.email }, ip);
    return { sent: true };
  }

  /** Latest 100 fraud flags, newest first; optional kind filter; user emails masked. */
  async listFraudFlags(kind?: AdminFraudFlagKind): Promise<AdminFraudFlagsResponse> {
    const rows = await this.database.db
      .select()
      .from(fraudFlags)
      .where(kind === undefined ? undefined : eq(fraudFlags.kind, kind))
      .orderBy(desc(fraudFlags.createdAt), desc(fraudFlags.id))
      .limit(LIST_LIMIT);
    return { flags: await this.withMaskedEmails(rows) };
  }

  /** Latest 100 cash reconciliations, newest first. */
  async listCashReconciliations(): Promise<AdminCashReconciliationsResponse> {
    const rows = await this.database.db
      .select()
      .from(cashReconciliations)
      .orderBy(desc(cashReconciliations.ranAt), desc(cashReconciliations.id))
      .limit(LIST_LIMIT);
    return {
      reconciliations: rows.map((row) => ({
        id: row.id,
        ranAt: row.ranAt.toISOString(),
        providerBalanceCents: row.providerBalanceCents,
        shipperCreditsCents: row.shipperCreditsCents,
        activeRewardsCents: row.activeRewardsCents,
        pendingCreditCents: row.pendingCreditCents,
        driverBalancesCents: row.driverBalancesCents,
        withdrawalsInFlightCents: row.withdrawalsInFlightCents,
        reserveFundCents: row.reserveFundCents,
        creditMismatches: row.creditMismatches,
        shortfallCents: row.shortfallCents,
        ok: row.ok,
      })),
    };
  }

  /**
   * What the panel may offer to request on a load (Part 28): an open reward review, refundable
   * unapplied payments, the refundable credit and the outcome correction. It mirrors the database
   * target checks without moving money; the request itself is validated again by the database.
   */
  private async loadMoneyActions(
    load: {
      shipperId: string;
      status: typeof loads.$inferSelect.status;
      outcome: typeof loads.$inferSelect.outcome;
      driverId: string | null;
      closedAt: Date | null;
      now: number;
    },
    loadId: string,
    alreadyCorrected: boolean,
  ): Promise<AdminLoadDetailResponse["moneyActions"]> {
    const db = this.database.db;
    const [charge, holdRow] = await Promise.all([
      db
        .select({ id: pixCharges.id })
        .from(pixCharges)
        .where(eq(pixCharges.loadId, loadId))
        .limit(1)
        .then((rows) => rows[0]),
      db
        .select({
          open: sql<boolean>`exists (select 1 from reward_holds h where h.load_id = ${loadId})
            and coalesce((
              select max(h.created_at) from reward_holds h where h.load_id = ${loadId}
            ) + interval '168 hours', now()) > now()
            and not exists (select 1 from reward_hold_decisions d where d.load_id = ${loadId})
            and exists (
              select 1 from driver_wallet_entries e
              where e.load_id = ${loadId}
                and e.kind in ('reward', 'reward_correction')
                and wallet_entry_available_at(e.load_id, e.available_at) > now()
            )`,
        })
        .from(loads)
        .where(eq(loads.id, loadId))
        .then((rows) => rows[0]),
    ]);
    const rewardHoldOpen =
      load.status === "closed" && load.outcome === "completed" && holdRow?.open === true;

    let refundablePayments: AdminLoadDetailResponse["moneyActions"]["refundablePayments"] = [];
    let refundableCreditCents = 0;
    let pixReturned = false;
    if (charge) {
      const [paymentRows, reversalRows, creditRows, balanceRow] = await Promise.all([
        db
          .select({
            id: pixPayments.id,
            endToEndId: pixPayments.endToEndId,
            amountCents: pixPayments.amountCents,
            disposition: pixPayments.disposition,
            createdAt: pixPayments.createdAt,
          })
          .from(pixPayments)
          .where(eq(pixPayments.chargeId, charge.id))
          .orderBy(
            asc(pixPayments.createdAt),
            sql`case when ${pixPayments.disposition} = 'applied' then 0 else 1 end`,
            asc(pixPayments.id),
          ),
        db
          .select({
            amountCents: pixChargeReversals.amountCents,
            reason: pixChargeReversals.reason,
            origin: pixChargeReversals.origin,
            paymentEndToEndId: pixChargeReversals.paymentEndToEndId,
          })
          .from(pixChargeReversals)
          .where(eq(pixChargeReversals.chargeId, charge.id)),
        db
          .select({
            credit: sql<number>`coalesce(sum(${shipperCreditEntries.amountCents}) filter (
              where ${shipperCreditEntries.kind} in ('cancelled', 'code_expired')
            ), 0)::int`,
            refunded: sql<boolean>`coalesce(bool_or(${shipperCreditEntries.kind} = 'refunded'), false)`,
          })
          .from(shipperCreditEntries)
          .where(eq(shipperCreditEntries.loadId, loadId))
          .then((rows) => rows[0]),
        db
          .select({ balanceCents: shipperCreditBalances.balanceCents })
          .from(shipperCreditBalances)
          .where(eq(shipperCreditBalances.shipperId, load.shipperId))
          .then((rows) => rows[0]),
      ]);

      const hasApplied = paymentRows.some((payment) => payment.disposition === "applied");
      const hasExtra = paymentRows.some((payment) => payment.disposition !== "applied");
      const hasMed = reversalRows.some((reversal) => reversal.reason === "med");
      const extraCents = paymentRows
        .filter((payment) => payment.disposition !== "applied")
        .reduce((sum, payment) => sum + payment.amountCents, 0);
      const resolvedCents = reversalRows
        .filter((reversal) => !hasApplied || reversal.reason !== "med")
        .reduce((sum, reversal) => sum + reversal.amountCents, 0);
      const refundedCents = reversalRows
        .filter((reversal) => reversal.reason !== "med")
        .reduce((sum, reversal) => sum + reversal.amountCents, 0);
      pixReturned = hasMed || refundedCents > extraCents;
      let remainingExtraCents = Math.max(0, extraCents - resolvedCents);
      const refundedPayments = new Set(
        reversalRows
          .filter(
            (reversal) => reversal.origin === "support" && reversal.paymentEndToEndId !== null,
          )
          .map((reversal) => reversal.paymentEndToEndId),
      );
      refundablePayments = [];
      const medAmbiguous = hasMed && hasExtra && hasApplied;
      if (!medAmbiguous) {
        for (const payment of paymentRows) {
          if (payment.disposition === "applied" || refundedPayments.has(payment.endToEndId)) {
            continue;
          }
          if (payment.amountCents > remainingExtraCents) continue;
          refundablePayments.push({
            endToEndId: payment.endToEndId,
            amountCents: payment.amountCents,
          });
          remainingExtraCents -= payment.amountCents;
        }
      }

      const applied = paymentRows.find((payment) => payment.disposition === "applied");
      const credit = creditRows?.credit ?? 0;
      const balance = balanceRow?.balanceCents ?? 0;
      if (
        load.status === "closed" &&
        (load.outcome === "cancelled" || load.outcome === "code_expired") &&
        applied &&
        credit > 0 &&
        balance > 0 &&
        creditRows?.refunded !== true
      ) {
        const reversed = reversalRows
          .filter(
            (reversal) =>
              reversal.paymentEndToEndId === null ||
              reversal.paymentEndToEndId === applied.endToEndId,
          )
          .reduce((sum, reversal) => sum + reversal.amountCents, 0);
        const refundable = Math.min(credit, balance, applied.amountCents - reversed);
        if (refundable > 0) refundableCreditCents = refundable;
      }
    }

    const maxAgeMs = RULES.OUTCOME_CORRECTION_MAX_DAYS * 24 * 60 * 60_000;
    const canCorrectOutcome =
      load.status === "closed" &&
      load.outcome === "unproven_delivery" &&
      load.driverId !== null &&
      load.closedAt !== null &&
      load.closedAt.getTime() >= load.now - maxAgeMs &&
      !alreadyCorrected &&
      !pixReturned;

    return {
      rewardHoldOpen,
      refundablePayments,
      refundableCreditCents,
      canCorrectOutcome,
    };
  }

  /** Maps fraud flags to the shared contract with the related account emails masked. */
  private async withMaskedEmails(rows: readonly FraudFlagRow[]): Promise<AdminFraudFlag[]> {
    const ids = new Set<string>();
    const idsByRow = rows.map((row) => flagUserIds(row));
    for (const row of idsByRow) {
      for (const id of row) ids.add(id);
    }
    const accounts =
      ids.size === 0
        ? []
        : await this.database.db
            .select({ id: users.id, email: users.email })
            .from(users)
            .where(inArray(users.id, [...ids]));
    const emails = new Map(accounts.map((account) => [account.id, account.email]));
    return rows.map((row, index) => ({
      id: row.id,
      kind: row.kind,
      dedupeKey: row.dedupeKey,
      loadId: row.loadId,
      userId: row.userId,
      userEmail: row.userId === null ? null : maskAdminEmail(emails.get(row.userId) ?? ""),
      otherUserId: row.otherUserId,
      otherUserEmail:
        row.otherUserId === null ? null : maskAdminEmail(emails.get(row.otherUserId) ?? ""),
      involvedEmails: (idsByRow[index] ?? []).map((id) => maskAdminEmail(emails.get(id) ?? "")),
      details: row.details,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

/** Every account id involved in a flag: both columns plus the comma-separated `details.userIds`. */
function flagUserIds(row: Pick<FraudFlagRow, "userId" | "otherUserId" | "details">): string[] {
  const ids = new Set<string>();
  if (row.userId !== null) ids.add(row.userId);
  if (row.otherUserId !== null) ids.add(row.otherUserId);
  const userIds = row.details.userIds;
  if (typeof userIds === "string") {
    for (const id of userIds.split(",")) {
      if (id !== "") ids.add(id);
    }
  }
  return [...ids];
}
