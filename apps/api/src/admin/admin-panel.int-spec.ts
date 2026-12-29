import { randomInt, randomUUID } from "node:crypto";
import {
  adminBanResponseSchema,
  adminCashReconciliationsResponseSchema,
  adminFraudFlagsResponseSchema,
  adminLoadDetailResponseSchema,
  adminLoadPointsResponseSchema,
  adminPasswordResetResponseSchema,
  adminReceiptResponseSchema,
  adminRevealResponseSchema,
  adminUserDetailResponseSchema,
  adminUserSearchResponseSchema,
  CURRENT_TRACKING_CONSENT_VERSION,
  isValidCpf,
  RULES,
} from "@rastreio/shared";
import { and, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { THROTTLE_RULES } from "../auth/auth.constants.js";
import {
  adminActions,
  cashReconciliations,
  deliveryReceipts,
  driverPayoutProfiles,
  fraudFlags,
  loads,
  moneyRequests,
  pixChargeReversals,
  pixCharges,
  pixPayments,
  routeSummaries,
  trackingPoints,
  users,
  withdrawals,
} from "../db/schema.js";
import { assertDefaultInjectIpUnused } from "../db/test-database.js";
import { FakePayoutProvider } from "../payments/fake-payout-provider.js";
import { PayoutProvider } from "../payments/payout-provider.js";
import { createAdmin, loginAdmin } from "../test/admin-fixtures.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
  insertLoad,
  mailsTo,
  markAccountDeleted,
  seedThrottle,
  tokenFromMail,
  userRow,
} from "../test/auth-fixtures.js";
import { insertCreditEntry } from "../test/load-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { maskAdminCpf, maskAdminEmail, maskAdminPixKey } from "./admin-masking.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  try {
    await assertDefaultInjectIpUnused(testApp.db);
  } finally {
    await testApp.app.close();
  }
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");

function adminCall(token: string, method: "GET" | "POST", url: string, payload?: object) {
  return inject(testApp.app, {
    method,
    url,
    headers: { "x-admin-session": token },
    ...(payload === undefined ? {} : { payload }),
  });
}

function userCall(token: string, method: "GET" | "POST", url: string, payload?: object) {
  return inject(testApp.app, {
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });
}

function loginUser(email: string, password = FIXTURE_PASSWORD) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/login",
    payload: { email, password },
  });
}

function expectReasonError(res: { statusCode: number; body: string }) {
  const body = expectApiError(res, 400, "invalid_body");
  expect(body).toEqual({ code: "invalid_body", fields: ["reason"] });
}

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

function syntheticCpf(): string {
  return String(randomInt(10_000_000_000, 100_000_000_000));
}

function validCpf(): string {
  const base = String(randomInt(100_000_000, 999_999_999));
  for (let tail = 0; tail < 100; tail++) {
    const cpf = base + String(tail).padStart(2, "0");
    if (isValidCpf(cpf)) return cpf;
  }
  throw new Error("no check digits");
}

/** Test-only: moves the safety and Pix key periods into the past, with triggers off. */
async function passPeriods(driverId: string): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      sql`update driver_wallet_entries set available_at = now() - interval '1 minute' where driver_id = ${driverId}`,
    );
    await tx.execute(
      sql`update driver_payout_profiles set pix_key_changed_at = now() - interval '25 hours' where driver_id = ${driverId}`,
    );
  });
}

async function ensureWithdrawalsUnpaused(): Promise<void> {
  const [latest] = await testApp.db
    .select({ ok: cashReconciliations.ok })
    .from(cashReconciliations)
    .orderBy(desc(cashReconciliations.ranAt), desc(cashReconciliations.id))
    .limit(1);
  if (latest !== undefined && !latest.ok) {
    await testApp.db.insert(cashReconciliations).values({
      providerBalanceCents: 0,
      shipperCreditsCents: 0,
      activeRewardsCents: 0,
      driverBalancesCents: 0,
      withdrawalsInFlightCents: 0,
      reserveFundCents: 0,
      creditMismatches: 0,
      shortfallCents: 0,
      ok: true,
    });
  }
}

async function driverWithPaidWithdrawal(failure?: "rejected") {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  await testApp.db
    .update(users)
    .set({ emailVerifiedAt: sql`now()` })
    .where(eq(users.id, driver.user.id));
  await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "closed",
  });
  const cpf = validCpf();
  const key = await userCall(driver.token, "POST", "/driver/wallet/pix-key", {
    password: FIXTURE_PASSWORD,
    cpf,
    pixKeyType: "email",
    pixKey: `motorista-${randomUUID().slice(0, 8)}@example.com`,
  });
  expect(key.statusCode).toBe(200);
  await passPeriods(driver.user.id);
  await ensureWithdrawalsUnpaused();
  if (failure) testApp.app.get<FakePayoutProvider>(PayoutProvider).failNext(failure);
  const withdrawn = await userCall(driver.token, "POST", "/driver/wallet/withdrawals", {
    requestId: randomUUID(),
    amountCents: 700,
    feeCents: 0,
  });
  expect(withdrawn.statusCode).toBe(200);
  return { ...driver, cpf };
}

async function driverWithPix() {
  const driver = await newUser("driver");
  const cpf = syntheticCpf();
  const pixKey = `motorista-${randomUUID().slice(0, 8)}@example.com`;
  await testApp.db
    .update(users)
    .set({ name: "Motorista Beta" })
    .where(eq(users.id, driver.user.id));
  await testApp.db
    .insert(driverPayoutProfiles)
    .values({ driverId: driver.user.id, cpf, pixKeyType: "email", pixKey });
  return { ...driver, cpf, pixKey };
}

/** A tracked load closed by a receipt, with one stored point and the photo in storage. */
async function deliveredLoad() {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const loadId = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "linked",
  });
  const started = await userCall(driver.token, "POST", `/driver/loads/${loadId}/tracking`, {
    consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
  });
  if (started.statusCode !== 200) throw new Error(`tracking start answered ${started.statusCode}`);
  const [loadRow] = await testApp.db
    .select({ startedAt: loads.trackingStartedAt })
    .from(loads)
    .where(eq(loads.id, loadId));
  if (!loadRow?.startedAt) throw new Error("tracking load without start");
  await testApp.db.insert(trackingPoints).values({
    loadId,
    recordedAt: loadRow.startedAt,
    lat: -23.55,
    lng: -46.63,
    accuracyMeters: 5,
    isMocked: false,
  });
  const delivered = await userCall(driver.token, "POST", `/driver/loads/${loadId}/receipt`, {
    takenAt: new Date().toISOString(),
    lat: -22.9,
    lng: -43.2,
    photoBase64: JPEG,
  });
  if (delivered.statusCode !== 200) {
    throw new Error(`receipt answered ${delivered.statusCode}: ${delivered.body}`);
  }
  return { shipper, driver, loadId };
}

describe("support panel views (AC-12.5)", () => {
  it("AC-12.5 searches masked accounts and opens a masked detail with CPF and Pix key", async () => {
    const admin = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, admin.admin);
    const driver = await driverWithPix();
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    const flagId = randomUUID();
    await testApp.db.insert(fraudFlags).values({
      id: flagId,
      kind: "many_releases",
      dedupeKey: `many_releases:${driver.user.id}:${randomUUID()}`,
      userId: driver.user.id,
      details: { releases: 4 },
    });

    const exact = await adminCall(session.token, "POST", "/admin/users/search", {
      query: driver.email.toUpperCase(),
    });
    expect(exact.statusCode).toBe(200);
    expect(exact.headers["cache-control"]).toBe("no-store");
    const exactBody = adminUserSearchResponseSchema.parse(JSON.parse(exact.body));
    expect(exactBody.users).toHaveLength(1);
    expect(exactBody.users[0]).toMatchObject({
      id: driver.user.id,
      role: "driver",
      name: "Motorista Beta",
      email: maskAdminEmail(driver.email),
      deletedAt: null,
      bannedAt: null,
    });
    expect(exact.body).not.toContain(driver.email);

    const prefix = await adminCall(session.token, "POST", "/admin/users/search", {
      query: driver.email.split("@")[0] ?? "",
    });
    expect(prefix.statusCode).toBe(200);
    const prefixBody = adminUserSearchResponseSchema.parse(JSON.parse(prefix.body));
    expect(prefixBody.users).toEqual([]);
    expect(prefix.body).not.toContain(driver.email);

    const byId = await adminCall(session.token, "POST", "/admin/users/search", {
      query: driver.user.id,
    });
    expect(byId.statusCode).toBe(200);
    const byIdBody = adminUserSearchResponseSchema.parse(JSON.parse(byId.body));
    expect(byIdBody.users).toHaveLength(1);
    expect(byIdBody.users[0]?.id).toBe(driver.user.id);

    const searchLogs = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(eq(adminActions.action, "search_users"), eq(adminActions.adminId, admin.admin.id)),
      );
    expect(searchLogs).toHaveLength(3);
    expect(searchLogs.map((row) => row.targetId).sort()).toEqual(["email", "email", "id"]);
    for (const row of searchLogs) {
      expect(row).toMatchObject({ targetType: "query", reason: null });
      expect(JSON.stringify(row)).not.toContain(driver.email);
      expect(row.after).toEqual({ querySha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    }

    const detail = await adminCall(session.token, "GET", `/admin/users/${driver.user.id}`);
    expect(detail.statusCode).toBe(200);
    expect(detail.headers["cache-control"]).toBe("no-store");
    const body = adminUserDetailResponseSchema.parse(JSON.parse(detail.body));
    expect(body.user).toMatchObject({
      id: driver.user.id,
      email: maskAdminEmail(driver.email),
      role: "driver",
      deletedAt: null,
      bannedAt: null,
      banReason: null,
    });
    expect(body.payout).toEqual({
      cpf: maskAdminCpf(driver.cpf),
      pixKeyType: "email",
      pixKey: maskAdminPixKey("email", driver.pixKey),
    });
    expect(body.loads.map((load) => load.id)).toContain(loadId);
    expect(body.wallet).not.toBeNull();
    expect(body.credit).toBeNull();
    expect(body.fraudFlags.map((flag) => flag.id)).toContain(flagId);
    expect(body.fraudFlags.find((flag) => flag.id === flagId)?.userEmail).toBe(
      maskAdminEmail(driver.email),
    );
    expect(detail.body).not.toContain(driver.email);
    expect(detail.body).not.toContain(driver.cpf);
    expect(detail.body).not.toContain(driver.pixKey);

    const viewActions = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(
          eq(adminActions.action, "view_user"),
          eq(adminActions.adminId, admin.admin.id),
          eq(adminActions.targetId, driver.user.id),
        ),
      );
    expect(viewActions).toHaveLength(1);
    expect(viewActions[0]).toMatchObject({ targetType: "user", reason: null });

    const shipperWithCredit = await newUser("shipper");
    const cancelledLoadId = await insertLoad(testApp.db, {
      shipperId: shipperWithCredit.user.id,
      status: "closed",
    });
    await insertCreditEntry(testApp.db, {
      shipperId: shipperWithCredit.user.id,
      loadId: cancelledLoadId,
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
    });
    const shipperDetail = await adminCall(
      session.token,
      "GET",
      `/admin/users/${shipperWithCredit.user.id}`,
    );
    expect(shipperDetail.statusCode).toBe(200);
    const shipperBody = adminUserDetailResponseSchema.parse(JSON.parse(shipperDetail.body));
    expect(shipperBody.wallet).toBeNull();
    expect(shipperBody.payout).toBeNull();
    expect(shipperBody.credit?.balanceCents).toBe(RULES.LOAD_PRICE_CENTS);
    expect(shipperBody.credit?.entries).toHaveLength(1);
  });

  it("AC-22.5 searches by email with POST /admin/users/search and the old GET answers 404", async () => {
    const admin = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, admin.admin);
    const target = await newUser("driver");

    const found = await adminCall(session.token, "POST", "/admin/users/search", {
      query: target.email,
    });
    expect(found.statusCode).toBe(200);
    expect(found.headers["cache-control"]).toBe("no-store");
    const body = adminUserSearchResponseSchema.parse(JSON.parse(found.body));
    expect(body.users).toHaveLength(1);
    expect(body.users[0]?.id).toBe(target.user.id);
    expect(found.body).not.toContain(target.email);

    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(eq(adminActions.action, "search_users"), eq(adminActions.adminId, admin.admin.id)),
      );
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ targetType: "query", targetId: "email", reason: null });
    expect(JSON.stringify(logs[0])).not.toContain(target.email);

    const oldGet = await adminCall(
      session.token,
      "GET",
      `/admin/users?query=${encodeURIComponent(target.email)}`,
    );
    expectApiError(oldGet, 404, "not_found");
  });

  it("AC-12.5 requires a reason to reveal, returns the clear value and logs it without the value", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const driver = await driverWithPix();

    expectReasonError(
      await adminCall(session.token, "POST", `/admin/users/${driver.user.id}/reveal`, {
        field: "email",
      }),
    );
    expectReasonError(
      await adminCall(session.token, "POST", `/admin/users/${driver.user.id}/reveal`, {
        field: "email",
        reason: "   ",
      }),
    );

    const clearEmail = await adminCall(
      session.token,
      "POST",
      `/admin/users/${driver.user.id}/reveal`,
      { field: "email", reason: "titular pediu confirmação" },
    );
    expect(clearEmail.statusCode).toBe(200);
    expect(adminRevealResponseSchema.parse(JSON.parse(clearEmail.body))).toEqual({
      field: "email",
      value: driver.email,
    });

    const clearCpf = await adminCall(
      session.token,
      "POST",
      `/admin/users/${driver.user.id}/reveal`,
      { field: "cpf", reason: "conferência de saque" },
    );
    expect(clearCpf.statusCode).toBe(200);
    expect(adminRevealResponseSchema.parse(JSON.parse(clearCpf.body))).toEqual({
      field: "cpf",
      value: driver.cpf,
    });

    const clearPix = await adminCall(
      session.token,
      "POST",
      `/admin/users/${driver.user.id}/reveal`,
      { field: "pixKey", reason: "conferência de saque" },
    );
    expect(clearPix.statusCode).toBe(200);
    expect(adminRevealResponseSchema.parse(JSON.parse(clearPix.body))).toEqual({
      field: "pixKey",
      value: driver.pixKey,
    });

    const revealActions = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(eq(adminActions.adminId, admin.admin.id), eq(adminActions.targetId, driver.user.id)),
      );
    const expected: [string, string][] = [
      ["reveal_email", "titular pediu confirmação"],
      ["reveal_cpf", "conferência de saque"],
      ["reveal_pixKey", "conferência de saque"],
    ];
    for (const [action, reason] of expected) {
      const row = revealActions.find((candidate) => candidate.action === action);
      expect(row).toMatchObject({ action, targetType: "user", reason });
      const logged = JSON.stringify({
        before: row?.before,
        after: row?.after,
        reason: row?.reason,
      });
      expect(logged).not.toContain(driver.email);
      expect(logged).not.toContain(driver.cpf);
      expect(logged).not.toContain(driver.pixKey);
    }
  });

  it("AC-12.5 throttles reveal after the per-admin limit", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const target = await newUser("shipper");
    await seedThrottle(
      testApp.db,
      "admin_reveal_email",
      { email: admin.admin.email },
      THROTTLE_RULES.admin_reveal_email.limit,
    );

    const res = await adminCall(session.token, "POST", `/admin/users/${target.user.id}/reveal`, {
      field: "email",
      reason: "teste de limite",
    });

    expectApiError(res, 429, "too_many_attempts");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("AC-12.5 throttles points and receipt views after the per-admin limit", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const trip = await deliveredLoad();
    await seedThrottle(
      testApp.db,
      "admin_view_points_email",
      { email: admin.admin.email },
      THROTTLE_RULES.admin_view_points_email.limit,
    );
    const points = await adminCall(session.token, "POST", `/admin/loads/${trip.loadId}/points`, {
      reason: "teste de limite de pontos",
    });
    expectApiError(points, 429, "too_many_attempts");
    expect(Number(points.headers["retry-after"])).toBeGreaterThan(0);

    await seedThrottle(
      testApp.db,
      "admin_view_receipt_email",
      { email: admin.admin.email },
      THROTTLE_RULES.admin_view_receipt_email.limit,
    );
    const receipt = await adminCall(session.token, "POST", `/admin/loads/${trip.loadId}/receipt`, {
      reason: "teste de limite de canhoto",
    });
    expectApiError(receipt, 429, "too_many_attempts");
    expect(Number(receipt.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("AC-12.5 logs view_load, view_points and view_receipt with reasons and returns points, summary and the photo", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const trip = await deliveredLoad();

    const detail = await adminCall(session.token, "GET", `/admin/loads/${trip.loadId}`);
    expect(detail.statusCode).toBe(200);
    const detailBody = adminLoadDetailResponseSchema.parse(JSON.parse(detail.body));
    expect(detailBody.load).toMatchObject({
      id: trip.loadId,
      status: "closed",
      outcome: "completed",
    });
    expect(detailBody.shipper.email).toBe(maskAdminEmail(trip.shipper.email));
    expect(detailBody.driver?.email).toBe(maskAdminEmail(trip.driver.email));
    expect(detailBody.timeline.map((event) => event.kind)).toContain("closed");
    expect(detailBody.coverage.source).toBe("points");
    expect(detailBody.coverage.pointCount).toBe(1);
    expect(detailBody.receipt).not.toBeNull();
    expect(detailBody.receipt?.photoDeletedAt).toBeNull();
    expect(detailBody.receipt).not.toHaveProperty("lat");
    expect(detailBody.receipt).not.toHaveProperty("lng");
    expect(detail.body).not.toContain(trip.shipper.email);
    expect(detail.body).not.toContain(trip.driver.email);
    expect(detail.body).not.toContain(JPEG);

    const viewLoad = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "view_load"), eq(adminActions.targetId, trip.loadId)));
    expect(viewLoad).toHaveLength(1);
    expect(viewLoad[0]).toMatchObject({
      adminId: admin.admin.id,
      targetType: "load",
      reason: null,
    });

    expectReasonError(
      await adminCall(session.token, "POST", `/admin/loads/${trip.loadId}/points`, {}),
    );
    const pointsRes = await adminCall(session.token, "POST", `/admin/loads/${trip.loadId}/points`, {
      reason: "analise de rota",
    });
    expect(pointsRes.statusCode).toBe(200);
    const pointsBody = adminLoadPointsResponseSchema.parse(JSON.parse(pointsRes.body));
    expect(pointsBody.points).toHaveLength(1);
    expect(pointsBody.points[0]).toMatchObject({ lat: -23.55, lng: -46.63, isMocked: false });
    expect(pointsBody.summary).toBeNull();

    await testApp.db.delete(trackingPoints).where(eq(trackingPoints.loadId, trip.loadId));
    const summaryPath: [number, number][] = [
      [-23.55, -46.63],
      [-22.9, -43.2],
    ];
    await testApp.db.insert(routeSummaries).values({
      loadId: trip.loadId,
      pointCount: 2,
      mockedCount: 1,
      firstRecordedAt: new Date(Date.now() - 120_000),
      lastRecordedAt: new Date(Date.now() - 60_000),
      distanceMeters: 1200,
      path: summaryPath,
    });
    const summaryRes = await adminCall(
      session.token,
      "POST",
      `/admin/loads/${trip.loadId}/points`,
      { reason: "analise de resumo" },
    );
    expect(summaryRes.statusCode).toBe(200);
    const summaryBody = adminLoadPointsResponseSchema.parse(JSON.parse(summaryRes.body));
    expect(summaryBody.points).toEqual([]);
    expect(summaryBody.summary).toMatchObject({
      pointCount: 2,
      mockedCount: 1,
      distanceMeters: 1200,
      path: summaryPath,
    });

    const viewPoints = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "view_points"), eq(adminActions.targetId, trip.loadId)));
    expect(viewPoints).toHaveLength(2);
    expect(viewPoints.map((row) => row.reason).sort()).toEqual([
      "analise de resumo",
      "analise de rota",
    ]);

    expectReasonError(
      await adminCall(session.token, "POST", `/admin/loads/${trip.loadId}/receipt`, {}),
    );
    const receiptRes = await adminCall(
      session.token,
      "POST",
      `/admin/loads/${trip.loadId}/receipt`,
      { reason: "conferencia de entrega" },
    );
    expect(receiptRes.statusCode).toBe(200);
    const receiptBody = adminReceiptResponseSchema.parse(JSON.parse(receiptRes.body));
    expect(receiptBody.photoBase64).toBe(JPEG);
    expect(receiptBody.takenAt).toEqual(expect.any(String));
    expect(receiptBody.lat).toBe(-22.9);
    expect(receiptBody.lng).toBe(-43.2);

    const viewReceipt = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "view_receipt"), eq(adminActions.targetId, trip.loadId)));
    expect(viewReceipt).toHaveLength(1);
    expect(viewReceipt[0]).toMatchObject({ reason: "conferencia de entrega" });
    expect(JSON.stringify(viewReceipt[0])).not.toContain(JPEG);
    expect(JSON.stringify(viewReceipt[0])).not.toContain("-22.9");

    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(deliveryReceipts)
        .set({ photoDeletedAt: sql`now()` })
        .where(eq(deliveryReceipts.loadId, trip.loadId));
    });
    const expired = await adminCall(session.token, "POST", `/admin/loads/${trip.loadId}/receipt`, {
      reason: "conferencia de entrega",
    });
    expectApiError(expired, 410, "receipt_expired");
  });
});

describe("support panel ban (AC-12.6)", () => {
  it("AC-12.6 support gets 403; superadmin bans with before/after in the log and a second ban gets 409", async () => {
    const support = await createAdmin(testApp.app, "support");
    const supportSession = await loginAdmin(testApp.app, support.admin);
    const superadmin = await createAdmin(testApp.app, "superadmin");
    const superadminSession = await loginAdmin(testApp.app, superadmin.admin);
    const target = await newUser("driver");

    const forbidden = await adminCall(
      supportSession.token,
      "POST",
      `/admin/users/${target.user.id}/ban`,
      { reason: "fraude confirmada" },
    );
    expectApiError(forbidden, 403, "admin_forbidden");
    expect((await userRow(testApp.db, target.user.id))?.bannedAt).toBeNull();

    expectReasonError(
      await adminCall(superadminSession.token, "POST", `/admin/users/${target.user.id}/ban`, {}),
    );

    const banned = await adminCall(
      superadminSession.token,
      "POST",
      `/admin/users/${target.user.id}/ban`,
      { reason: "  Fraude confirmada  " },
    );
    expect(banned.statusCode).toBe(200);
    const body = adminBanResponseSchema.parse(JSON.parse(banned.body));
    expect(body.banReason).toBe("Fraude confirmada");
    const row = await userRow(testApp.db, target.user.id);
    expect(row?.banReason).toBe("Fraude confirmada");
    expect(row?.bannedAt?.getTime()).toBe(new Date(body.bannedAt).getTime());

    const login = await loginUser(target.email);
    expectApiError(login, 403, "account_banned");

    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "ban_user"), eq(adminActions.targetId, target.user.id)));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      adminId: superadmin.admin.id,
      targetType: "user",
      reason: "Fraude confirmada",
      before: { bannedAt: null },
      after: { bannedAt: body.bannedAt, banReason: "Fraude confirmada" },
    });

    const second = await adminCall(
      superadminSession.token,
      "POST",
      `/admin/users/${target.user.id}/ban`,
      { reason: "tentativa repetida" },
    );
    expectApiError(second, 409, "already_banned");
    const logsAfter = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "ban_user"), eq(adminActions.targetId, target.user.id)));
    expect(logsAfter).toHaveLength(1);
  });

  it("AC-12.6 concurrent bans yield one 200 and one 409 with a single ban_user record for the winner", async () => {
    const first = await createAdmin(testApp.app, "superadmin");
    const second = await createAdmin(testApp.app, "superadmin");
    const firstSession = await loginAdmin(testApp.app, first.admin);
    const secondSession = await loginAdmin(testApp.app, second.admin);
    const target = await newUser("driver");
    const contenders = [
      { adminId: first.admin.id, token: firstSession.token, reason: "primeiro motivo" },
      { adminId: second.admin.id, token: secondSession.token, reason: "segundo motivo" },
    ];

    const results = await Promise.all(
      contenders.map(async (entry) => ({
        ...entry,
        res: await adminCall(entry.token, "POST", `/admin/users/${target.user.id}/ban`, {
          reason: entry.reason,
        }),
      })),
    );

    expect(results.map((entry) => entry.res.statusCode).sort()).toEqual([200, 409]);
    const winner = results.find((entry) => entry.res.statusCode === 200);
    const loser = results.find((entry) => entry.res.statusCode === 409);
    if (!winner || !loser) throw new Error("expected one winning and one losing ban");
    const body = adminBanResponseSchema.parse(JSON.parse(winner.res.body));
    expect(body.banReason).toBe(winner.reason);
    expectApiError(loser.res, 409, "already_banned");

    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "ban_user"), eq(adminActions.targetId, target.user.id)));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      adminId: winner.adminId,
      targetType: "user",
      reason: winner.reason,
      before: { bannedAt: null },
      after: { bannedAt: body.bannedAt, banReason: winner.reason },
    });
  });
});

describe("support panel CPF release (AC-22.3)", () => {
  it("AC-22.3 releases a driver's CPF with no withdrawal, logs it and frees the CPF", async () => {
    const support = await createAdmin(testApp.app, "support");
    const supportSession = await loginAdmin(testApp.app, support.admin);
    const superadmin = await createAdmin(testApp.app, "superadmin");
    const superadminSession = await loginAdmin(testApp.app, superadmin.admin);
    const holder = await newUser("driver");
    const owner = await newUser("driver");
    const cpf = validCpf();

    const registered = await userCall(holder.token, "POST", "/driver/wallet/pix-key", {
      password: FIXTURE_PASSWORD,
      cpf,
      pixKeyType: "email",
      pixKey: "cadastro-errado@example.com",
    });
    expect(registered.statusCode).toBe(200);
    expectApiError(
      await userCall(owner.token, "POST", "/driver/wallet/pix-key", {
        password: FIXTURE_PASSWORD,
        cpf,
        pixKeyType: "email",
        pixKey: "dono@example.com",
      }),
      409,
      "cpf_in_use",
    );

    const forbidden = await adminCall(
      supportSession.token,
      "POST",
      `/admin/users/${holder.user.id}/release-cpf`,
      { reason: "CPF cadastrado por outra pessoa" },
    );
    expectApiError(forbidden, 403, "admin_forbidden");
    expectReasonError(
      await adminCall(
        superadminSession.token,
        "POST",
        `/admin/users/${holder.user.id}/release-cpf`,
        {},
      ),
    );

    const shipper = await newUser("shipper");
    expectApiError(
      await adminCall(
        superadminSession.token,
        "POST",
        `/admin/users/${shipper.user.id}/release-cpf`,
        { reason: "conta errada" },
      ),
      404,
      "not_found",
    );
    const noProfile = await newUser("driver");
    expectApiError(
      await adminCall(
        superadminSession.token,
        "POST",
        `/admin/users/${noProfile.user.id}/release-cpf`,
        { reason: "conta errada" },
      ),
      404,
      "not_found",
    );

    const released = await adminCall(
      superadminSession.token,
      "POST",
      `/admin/users/${holder.user.id}/release-cpf`,
      { reason: "  CPF cadastrado por outra pessoa  " },
    );
    expect(released.statusCode).toBe(204);
    expect(released.body).toBe("");
    const profiles = await testApp.db
      .select()
      .from(driverPayoutProfiles)
      .where(eq(driverPayoutProfiles.driverId, holder.user.id));
    expect(profiles).toEqual([]);

    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(eq(adminActions.action, "release_cpf"), eq(adminActions.targetId, holder.user.id)),
      );
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      adminId: superadmin.admin.id,
      targetType: "user",
      reason: "CPF cadastrado por outra pessoa",
      before: { hasPayoutProfile: true },
      after: { hasPayoutProfile: false },
    });
    const logged = JSON.stringify({
      before: logs[0]?.before,
      after: logs[0]?.after,
      reason: logs[0]?.reason,
    });
    expect(logged).not.toContain(cpf);

    const ownerRegistered = await userCall(owner.token, "POST", "/driver/wallet/pix-key", {
      password: FIXTURE_PASSWORD,
      cpf,
      pixKeyType: "email",
      pixKey: "dono@example.com",
    });
    expect(ownerRegistered.statusCode).toBe(200);

    const nextCpf = validCpf();
    const holderRegistered = await userCall(holder.token, "POST", "/driver/wallet/pix-key", {
      password: FIXTURE_PASSWORD,
      cpf: nextCpf,
      pixKeyType: "email",
      pixKey: "novo@example.com",
    });
    expect(holderRegistered.statusCode).toBe(200);
  });

  it("AC-22.3 refuses to release a CPF when the account had a withdrawal", async () => {
    const superadmin = await createAdmin(testApp.app, "superadmin");
    const superadminSession = await loginAdmin(testApp.app, superadmin.admin);
    const driver = await driverWithPaidWithdrawal();

    const refused = await adminCall(
      superadminSession.token,
      "POST",
      `/admin/users/${driver.user.id}/release-cpf`,
      { reason: "CPF cadastrado por outra pessoa" },
    );

    expectApiError(refused, 409, "cpf_has_withdrawals");
    const [profile] = await testApp.db
      .select()
      .from(driverPayoutProfiles)
      .where(eq(driverPayoutProfiles.driverId, driver.user.id));
    expect(profile?.cpf).toBe(driver.cpf);
    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(eq(adminActions.action, "release_cpf"), eq(adminActions.targetId, driver.user.id)),
      );
    expect(logs).toEqual([]);
  });
});

describe("support panel CPF release after a failed withdrawal (AC-22.3)", () => {
  it("AC-22.3 releases a CPF whose only withdrawal failed", async () => {
    const superadmin = await createAdmin(testApp.app, "superadmin");
    const superadminSession = await loginAdmin(testApp.app, superadmin.admin);
    const driver = await driverWithPaidWithdrawal("rejected");
    const [withdrawal] = await testApp.db
      .select({ status: withdrawals.status })
      .from(withdrawals)
      .where(eq(withdrawals.driverId, driver.user.id));
    expect(withdrawal?.status).toBe("failed");

    const released = await adminCall(
      superadminSession.token,
      "POST",
      `/admin/users/${driver.user.id}/release-cpf`,
      { reason: "Provedor recusou: CPF de outra pessoa" },
    );

    expect(released.statusCode).toBe(204);
    const profiles = await testApp.db
      .select()
      .from(driverPayoutProfiles)
      .where(eq(driverPayoutProfiles.driverId, driver.user.id));
    expect(profiles).toEqual([]);
  });
});

describe("support panel fraud flags, cash and reset link (AC-12.7)", () => {
  it("AC-12.7 lists fraud flags and cash reconciliations newest first with masked user emails", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    const keys = {
      older: `many_releases:${driver.user.id}:${randomUUID()}`,
      middle: `repeated_pair:${shipper.user.id}:${driver.user.id}:${randomUUID()}`,
      newer: `fast_receipt:${loadId}:${randomUUID()}`,
    };
    const base = Date.now() - 10 * 60_000;
    await testApp.db.insert(fraudFlags).values([
      {
        kind: "many_releases",
        dedupeKey: keys.older,
        userId: driver.user.id,
        details: { releases: 5 },
        createdAt: new Date(base),
      },
      {
        kind: "repeated_pair",
        dedupeKey: keys.middle,
        userId: driver.user.id,
        otherUserId: shipper.user.id,
        details: { loads: 4 },
        createdAt: new Date(base + 60_000),
      },
      {
        kind: "fast_receipt",
        dedupeKey: keys.newer,
        loadId,
        userId: driver.user.id,
        details: { seconds: 120 },
        createdAt: new Date(base + 120_000),
      },
    ]);

    const flagsRes = await adminCall(session.token, "GET", "/admin/fraud-flags");
    expect(flagsRes.statusCode).toBe(200);
    expect(flagsRes.headers["cache-control"]).toBe("no-store");
    const flagsBody = adminFraudFlagsResponseSchema.parse(JSON.parse(flagsRes.body));
    expect(flagsBody.flags.length).toBeLessThanOrEqual(100);
    const indexOf = (key: string) => flagsBody.flags.findIndex((flag) => flag.dedupeKey === key);
    expect(indexOf(keys.newer)).toBeGreaterThan(-1);
    expect(indexOf(keys.newer)).toBeLessThan(indexOf(keys.middle));
    expect(indexOf(keys.middle)).toBeLessThan(indexOf(keys.older));
    const repeated = flagsBody.flags.find((flag) => flag.dedupeKey === keys.middle);
    expect(repeated).toMatchObject({
      kind: "repeated_pair",
      userId: driver.user.id,
      userEmail: maskAdminEmail(driver.email),
      otherUserId: shipper.user.id,
      otherUserEmail: maskAdminEmail(shipper.email),
    });
    expect(flagsRes.body).not.toContain(driver.email);
    expect(flagsRes.body).not.toContain(shipper.email);

    const filtered = await adminCall(session.token, "GET", "/admin/fraud-flags?kind=fast_receipt");
    expect(filtered.statusCode).toBe(200);
    const filteredBody = adminFraudFlagsResponseSchema.parse(JSON.parse(filtered.body));
    expect(filteredBody.flags.length).toBeGreaterThan(0);
    expect(filteredBody.flags.every((flag) => flag.kind === "fast_receipt")).toBe(true);
    expect(filteredBody.flags.map((flag) => flag.dedupeKey)).toContain(keys.newer);

    const reconciliationBase = Date.now() - 5_000;
    const olderReconciliation = await testApp.db
      .insert(cashReconciliations)
      .values({
        ranAt: new Date(reconciliationBase),
        providerBalanceCents: 10_000,
        shipperCreditsCents: 500,
        activeRewardsCents: 700,
        pendingCreditCents: 0,
        driverBalancesCents: 700,
        withdrawalsInFlightCents: 0,
        reserveFundCents: 80,
        creditMismatches: 0,
        shortfallCents: 0,
        ok: true,
      })
      .returning({ id: cashReconciliations.id });
    const newerReconciliation = await testApp.db
      .insert(cashReconciliations)
      .values({
        ranAt: new Date(reconciliationBase + 2_000),
        providerBalanceCents: 20_000,
        shipperCreditsCents: 0,
        activeRewardsCents: 0,
        pendingCreditCents: 0,
        driverBalancesCents: 0,
        withdrawalsInFlightCents: 0,
        reserveFundCents: 80,
        creditMismatches: 1,
        shortfallCents: 0,
        ok: false,
      })
      .returning({ id: cashReconciliations.id });
    const olderId = olderReconciliation[0]?.id;
    const newerId = newerReconciliation[0]?.id;
    if (!olderId || !newerId) throw new Error("insert returned no row");

    const cashRes = await adminCall(session.token, "GET", "/admin/cash-reconciliations");
    expect(cashRes.statusCode).toBe(200);
    const cashBody = adminCashReconciliationsResponseSchema.parse(JSON.parse(cashRes.body));
    expect(cashBody.reconciliations.length).toBeLessThanOrEqual(100);
    const newerIndex = cashBody.reconciliations.findIndex((row) => row.id === newerId);
    const olderIndex = cashBody.reconciliations.findIndex((row) => row.id === olderId);
    expect(newerIndex).toBeGreaterThan(-1);
    expect(olderIndex).toBeGreaterThan(-1);
    expect(newerIndex).toBeLessThan(olderIndex);
    expect(cashBody.reconciliations[newerIndex]).toMatchObject({
      providerBalanceCents: 20_000,
      creditMismatches: 1,
      ok: false,
    });
  });

  it("AC-12.7 sends the standard reset email with a reason, logs it and respects the email throttle", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const target = await newUser("driver");

    expectReasonError(
      await adminCall(session.token, "POST", `/admin/users/${target.user.id}/password-reset`, {}),
    );

    const sent = await adminCall(
      session.token,
      "POST",
      `/admin/users/${target.user.id}/password-reset`,
      { reason: "pessoa pediu pelo telefone" },
    );
    expect(sent.statusCode).toBe(200);
    expect(adminPasswordResetResponseSchema.parse(JSON.parse(sent.body))).toEqual({ sent: true });
    const mails = mailsTo(testApp.app, target.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toBe("Redefinir sua senha do Rastreio Fácil");
    tokenFromMail(mails[0] ?? { to: "", subject: "", text: "" });

    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(
          eq(adminActions.action, "send_password_reset"),
          eq(adminActions.targetId, target.user.id),
        ),
      );
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      adminId: admin.admin.id,
      targetType: "user",
      reason: "pessoa pediu pelo telefone",
    });

    await seedThrottle(
      testApp.db,
      "reset_request_email",
      { email: target.email },
      THROTTLE_RULES.reset_request_email.limit,
    );
    const throttled = await adminCall(
      session.token,
      "POST",
      `/admin/users/${target.user.id}/password-reset`,
      { reason: "pedido repetido" },
    );
    expectApiError(throttled, 429, "too_many_attempts");
    expect(mailsTo(testApp.app, target.email)).toHaveLength(1);
    const logsAfter = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(
          eq(adminActions.action, "send_password_reset"),
          eq(adminActions.targetId, target.user.id),
        ),
      );
    expect(logsAfter).toHaveLength(2);
    expect(logsAfter.map((row) => row.reason).sort()).toEqual([
      "pedido repetido",
      "pessoa pediu pelo telefone",
    ]);
    expect(logsAfter.every((row) => row.after === null)).toBe(true);
  });

  it("AC-12.7 refuses password reset for a banned or deleted account with 409 account_unavailable", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const banned = await newUser("driver");
    await testApp.db
      .update(users)
      .set({ bannedAt: sql`now()`, banReason: "fraude confirmada" })
      .where(eq(users.id, banned.user.id));
    const deleted = await newUser("shipper");
    await markAccountDeleted(testApp.db, deleted.user.id);

    const bannedRes = await adminCall(
      session.token,
      "POST",
      `/admin/users/${banned.user.id}/password-reset`,
      { reason: "tentativa de recuperacao" },
    );
    expectApiError(bannedRes, 409, "account_unavailable");
    const deletedRes = await adminCall(
      session.token,
      "POST",
      `/admin/users/${deleted.user.id}/password-reset`,
      { reason: "tentativa de recuperacao" },
    );
    expectApiError(deletedRes, 409, "account_unavailable");
    expect(mailsTo(testApp.app, banned.email)).toEqual([]);
  });
});

describe("shared device flags in the panel (AC-17.3)", () => {
  it("AC-17.3 shows a shared_device flag on every involved account and masks all their emails", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const accounts = await Promise.all([newUser("shipper"), newUser("driver"), newUser("shipper")]);
    const ids = accounts.map((account) => account.user.id).sort();
    const installationId = randomUUID();
    const dedupeKey = `shared_device:${randomUUID()}:${randomUUID()}`;
    await testApp.db.insert(fraudFlags).values({
      kind: "shared_device",
      dedupeKey,
      userId: ids[0] ?? null,
      otherUserId: null,
      details: {
        accounts: ids.length,
        userIds: ids.join(","),
        installationIdShort: installationId.slice(0, 8),
      },
    });

    const flagsRes = await adminCall(session.token, "GET", "/admin/fraud-flags");
    expect(flagsRes.statusCode).toBe(200);
    const flag = adminFraudFlagsResponseSchema
      .parse(JSON.parse(flagsRes.body))
      .flags.find((candidate) => candidate.dedupeKey === dedupeKey);
    expect(flag).toBeDefined();
    const emailsById = new Map(accounts.map((account) => [account.user.id, account.email]));
    expect(flag?.involvedEmails).toEqual(ids.map((id) => maskAdminEmail(emailsById.get(id) ?? "")));
    for (const account of accounts) {
      expect(flagsRes.body).not.toContain(account.email);
    }

    for (const account of accounts) {
      const detailRes = await adminCall(session.token, "GET", `/admin/users/${account.user.id}`);
      expect(detailRes.statusCode).toBe(200);
      const detail = adminUserDetailResponseSchema.parse(JSON.parse(detailRes.body));
      expect(detail.fraudFlags.some((candidate) => candidate.dedupeKey === dedupeKey)).toBe(true);
    }
  });
});

async function chargeForLoad(loadId: string) {
  const [charge] = await testApp.db
    .select()
    .from(pixCharges)
    .where(eq(pixCharges.loadId, loadId))
    .limit(1);
  if (!charge) throw new Error("charge missing");
  return charge;
}

function pixEndToEndId(): string {
  return randomUUID().replaceAll("-", "");
}

async function insertPixPayment(
  chargeId: string,
  disposition: "applied" | "late" | "duplicate" | "amount_mismatch",
  amountCents: number,
  options: { id?: string; createdAt?: Date; paidAt?: Date | null } = {},
): Promise<string> {
  const endToEndId = pixEndToEndId();
  const createdAt = options.createdAt ?? new Date(Date.now() - 60_000);
  await testApp.db.insert(pixPayments).values({
    ...(options.id === undefined ? {} : { id: options.id }),
    chargeId,
    endToEndId,
    amountCents,
    disposition,
    paidAt: options.paidAt === undefined ? createdAt : options.paidAt,
    createdAt,
  });
  return endToEndId;
}

async function insertPixReversal(
  chargeId: string,
  reason: "med" | "refund",
  amountCents: number,
  options: { id?: string; origin?: "webhook" | "support"; createdAt?: Date } = {},
): Promise<string> {
  const endToEndId = pixEndToEndId();
  await testApp.db.insert(pixChargeReversals).values({
    ...(options.id === undefined ? {} : { id: options.id }),
    chargeId,
    endToEndId,
    amountCents,
    reason,
    origin: options.origin ?? "webhook",
    createdAt: options.createdAt ?? new Date(Date.now() - 30_000),
  });
  return endToEndId;
}

describe("support panel Pix records (AC-25.1, AC-25.2)", () => {
  it("AC-25.1 returns the charge, payments and reversal of a paid load in order", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const [charge] = await testApp.db
      .select()
      .from(pixCharges)
      .where(eq(pixCharges.loadId, loadId))
      .limit(1);
    if (!charge) throw new Error("charge missing");
    const base = new Date(Date.now() - 20 * 60_000);
    const appliedId = randomUUID().replaceAll("-", "");
    const duplicateId = randomUUID().replaceAll("-", "");
    const reversalId = randomUUID().replaceAll("-", "");
    const appliedPaidAt = new Date(base.getTime() + 1_000);
    await testApp.db.insert(pixPayments).values([
      {
        chargeId: charge.id,
        endToEndId: duplicateId,
        amountCents: 1_500,
        disposition: "duplicate",
        paidAt: new Date(base.getTime() + 120_000),
        createdAt: new Date(base.getTime() + 120_000),
      },
      {
        chargeId: charge.id,
        endToEndId: appliedId,
        amountCents: RULES.LOAD_PRICE_CENTS,
        disposition: "applied",
        paidAt: appliedPaidAt,
        createdAt: base,
      },
    ]);
    const requester = await createAdmin(testApp.app, "superadmin");
    const approver = await createAdmin(testApp.app, "superadmin");
    await testApp.db.transaction(async (tx) => {
      const [request] = await tx
        .insert(moneyRequests)
        .values({
          kind: "pix_refund",
          amountCents: 0,
          paymentEndToEndId: duplicateId,
          reason: "Pix em duplicidade",
          requestedBy: requester.admin.id,
        })
        .returning({ id: moneyRequests.id });
      if (!request) throw new Error("insert returned no row");
      await tx
        .update(moneyRequests)
        .set({ status: "executed", decidedBy: approver.admin.id })
        .where(eq(moneyRequests.id, request.id));
      await tx.insert(pixChargeReversals).values({
        chargeId: charge.id,
        endToEndId: reversalId,
        amountCents: 1_500,
        reason: "refund",
        origin: "support",
        paymentEndToEndId: duplicateId,
        moneyRequestId: request.id,
        createdAt: new Date(base.getTime() + 180_000),
      });
    });

    const res = await adminCall(session.token, "GET", `/admin/loads/${loadId}`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = adminLoadDetailResponseSchema.parse(JSON.parse(res.body));
    const pix = body.pix;
    if (pix === null) throw new Error("pix missing");
    expect(pix.charge).toEqual({
      status: "paid",
      provider: charge.provider,
      providerChargeId: charge.providerChargeId,
      baseCents: RULES.LOAD_PRICE_CENTS,
      feeCents: 0,
      totalCents: RULES.LOAD_PRICE_CENTS,
      expiresAt: charge.expiresAt.toISOString(),
      paidAt: charge.paidAt?.toISOString() ?? null,
      createdAt: charge.createdAt.toISOString(),
    });
    expect(pix.payments).toEqual([
      {
        endToEndId: appliedId,
        amountCents: RULES.LOAD_PRICE_CENTS,
        disposition: "applied",
        paidAt: appliedPaidAt.toISOString(),
        createdAt: base.toISOString(),
      },
      {
        endToEndId: duplicateId,
        amountCents: 1_500,
        disposition: "duplicate",
        paidAt: new Date(base.getTime() + 120_000).toISOString(),
        createdAt: new Date(base.getTime() + 120_000).toISOString(),
        refunded: true,
      },
    ]);
    expect(pix.reversals).toEqual([
      {
        endToEndId: reversalId,
        amountCents: 1_500,
        reason: "refund",
        origin: "support",
        createdAt: new Date(base.getTime() + 180_000).toISOString(),
      },
    ]);
    expect(pix.returned).toBe(false);
    expect(pix.unreturnedExtraCents).toBe(0);

    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "view_load"), eq(adminActions.targetId, loadId)));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ before: null, after: null, reason: null });
    expect(JSON.stringify(logs[0])).not.toContain(appliedId);
    expect(JSON.stringify(logs[0])).not.toContain(reversalId);
    if (charge.providerChargeId !== null) {
      expect(JSON.stringify(logs[0])).not.toContain(charge.providerChargeId);
    }
  });

  it("AC-25.2 flags returned on MED, reports unreturned extra of a late payment and null for credit-only", async () => {
    const admin = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");

    const medLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const [medCharge] = await testApp.db
      .select()
      .from(pixCharges)
      .where(eq(pixCharges.loadId, medLoadId))
      .limit(1);
    if (!medCharge) throw new Error("charge missing");
    const medReversalId = randomUUID().replaceAll("-", "");
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: medCharge.id,
      endToEndId: medReversalId,
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "med",
      origin: "webhook",
      createdAt: new Date(Date.now() - 10 * 60_000),
    });
    const medRes = await adminCall(session.token, "GET", `/admin/loads/${medLoadId}`);
    expect(medRes.statusCode).toBe(200);
    const medBody = adminLoadDetailResponseSchema.parse(JSON.parse(medRes.body));
    expect(medBody.pix?.returned).toBe(true);
    expect(medBody.pix?.medAmbiguous).toBe(false);
    expect(medBody.pix?.reversals).toHaveLength(1);
    expect(medBody.pix?.reversals[0]).toMatchObject({
      endToEndId: medReversalId,
      reason: "med",
      origin: "webhook",
    });

    const lateLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "payment_expired",
    });
    const [lateCharge] = await testApp.db
      .select()
      .from(pixCharges)
      .where(eq(pixCharges.loadId, lateLoadId))
      .limit(1);
    if (!lateCharge) throw new Error("charge missing");
    const latePaymentId = randomUUID().replaceAll("-", "");
    const latePaidAt = new Date(Date.now() - 5 * 60_000);
    await testApp.db.insert(pixPayments).values({
      chargeId: lateCharge.id,
      endToEndId: latePaymentId,
      amountCents: 700,
      disposition: "late",
      paidAt: latePaidAt,
      createdAt: latePaidAt,
    });
    const lateRes = await adminCall(session.token, "GET", `/admin/loads/${lateLoadId}`);
    expect(lateRes.statusCode).toBe(200);
    const lateBody = adminLoadDetailResponseSchema.parse(JSON.parse(lateRes.body));
    expect(lateBody.pix?.returned).toBe(false);
    expect(lateBody.pix?.unreturnedExtraCents).toBe(700);
    expect(lateBody.pix?.medAmbiguous).toBe(false);
    expect(lateBody.pix?.payments).toEqual([
      {
        endToEndId: latePaymentId,
        amountCents: 700,
        disposition: "late",
        paidAt: latePaidAt.toISOString(),
        createdAt: latePaidAt.toISOString(),
      },
    ]);

    const cancelledId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "closed",
    });
    await insertCreditEntry(testApp.db, {
      shipperId: shipper.user.id,
      loadId: cancelledId,
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
    });
    const created = await userCall(shipper.token, "POST", "/loads", {
      requestId: randomUUID(),
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
      expectedPixTotalCents: 0,
    });
    expect(created.statusCode).toBe(201);
    const creditLoadId = (JSON.parse(created.body) as { id: string }).id;
    const creditRes = await adminCall(session.token, "GET", `/admin/loads/${creditLoadId}`);
    expect(creditRes.statusCode).toBe(200);
    const creditBody = adminLoadDetailResponseSchema.parse(JSON.parse(creditRes.body));
    expect(creditBody.load.paidAt).not.toBeNull();
    expect(creditBody.pix).toBeNull();
  });

  it("AC-25.2 shows a failed charge with no payments or reversals", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "awaiting_payment",
    });
    await testApp.db
      .update(pixCharges)
      .set({ status: "failed" })
      .where(eq(pixCharges.loadId, loadId));

    const res = await adminCall(session.token, "GET", `/admin/loads/${loadId}`);
    expect(res.statusCode).toBe(200);
    const body = adminLoadDetailResponseSchema.parse(JSON.parse(res.body));
    const pix = body.pix;
    if (pix === null) throw new Error("pix missing");
    expect(pix.charge.status).toBe("failed");
    expect(pix.payments).toEqual([]);
    expect(pix.reversals).toEqual([]);
    expect(pix.returned).toBe(false);
    expect(pix.unreturnedExtraCents).toBe(0);
    expect(pix.medAmbiguous).toBe(false);
  });

  it("AC-25.2 counts a MED against a late-only payment when no payment was applied", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "payment_expired",
    });
    const charge = await chargeForLoad(loadId);
    await insertPixPayment(charge.id, "late", 700);
    await insertPixReversal(charge.id, "med", 700);

    const res = await adminCall(session.token, "GET", `/admin/loads/${loadId}`);
    expect(res.statusCode).toBe(200);
    const pix = adminLoadDetailResponseSchema.parse(JSON.parse(res.body)).pix;
    if (pix === null) throw new Error("pix missing");
    expect(pix.returned).toBe(true);
    expect(pix.unreturnedExtraCents).toBe(0);
    expect(pix.medAmbiguous).toBe(false);
  });

  it("AC-25.2 keeps the extra total from a MED when an applied payment exists and flags it", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const charge = await chargeForLoad(loadId);
    await insertPixPayment(charge.id, "applied", RULES.LOAD_PRICE_CENTS);
    await insertPixPayment(charge.id, "duplicate", 1_500);
    await insertPixReversal(charge.id, "med", 1_500);

    const res = await adminCall(session.token, "GET", `/admin/loads/${loadId}`);
    expect(res.statusCode).toBe(200);
    const pix = adminLoadDetailResponseSchema.parse(JSON.parse(res.body)).pix;
    if (pix === null) throw new Error("pix missing");
    expect(pix.returned).toBe(true);
    expect(pix.unreturnedExtraCents).toBe(1_500);
    expect(pix.medAmbiguous).toBe(true);
  });

  it("AC-25.2 clamps a refund larger than the extras to zero and flags the load as returned", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const charge = await chargeForLoad(loadId);
    await insertPixPayment(charge.id, "applied", RULES.LOAD_PRICE_CENTS);
    await insertPixPayment(charge.id, "duplicate", 1_500);
    await insertPixReversal(charge.id, "refund", 2_000);

    const res = await adminCall(session.token, "GET", `/admin/loads/${loadId}`);
    expect(res.statusCode).toBe(200);
    const pix = adminLoadDetailResponseSchema.parse(JSON.parse(res.body)).pix;
    if (pix === null) throw new Error("pix missing");
    expect(pix.returned).toBe(true);
    expect(pix.unreturnedExtraCents).toBe(0);
    expect(pix.medAmbiguous).toBe(false);
  });

  it("AC-25.2 reports the remainder of a partial refund of an extra payment", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const charge = await chargeForLoad(loadId);
    await insertPixPayment(charge.id, "applied", RULES.LOAD_PRICE_CENTS);
    await insertPixPayment(charge.id, "duplicate", 1_500);
    await insertPixReversal(charge.id, "refund", 500);

    const res = await adminCall(session.token, "GET", `/admin/loads/${loadId}`);
    expect(res.statusCode).toBe(200);
    const pix = adminLoadDetailResponseSchema.parse(JSON.parse(res.body)).pix;
    if (pix === null) throw new Error("pix missing");
    expect(pix.returned).toBe(false);
    expect(pix.unreturnedExtraCents).toBe(1_000);
    expect(pix.medAmbiguous).toBe(false);
  });

  it("AC-25.1 orders tied payments with applied first and then by id, and reversals by id", async () => {
    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const charge = await chargeForLoad(loadId);
    const at = new Date(Date.now() - 60_000);
    const lowId = "00000000-0000-4000-8000-000000000001";
    const middleId = "77777777-7777-4777-8777-777777777777";
    const highId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const duplicateOne = await insertPixPayment(charge.id, "duplicate", 100, {
      id: lowId,
      createdAt: at,
    });
    const duplicateTwo = await insertPixPayment(charge.id, "duplicate", 200, {
      id: middleId,
      createdAt: at,
    });
    const applied = await insertPixPayment(charge.id, "applied", RULES.LOAD_PRICE_CENTS, {
      id: highId,
      createdAt: at,
    });
    const reversalLow = await insertPixReversal(charge.id, "refund", 100, {
      id: lowId,
      createdAt: at,
    });
    const reversalHigh = await insertPixReversal(charge.id, "refund", 100, {
      id: highId,
      createdAt: at,
    });

    const res = await adminCall(session.token, "GET", `/admin/loads/${loadId}`);
    expect(res.statusCode).toBe(200);
    const pix = adminLoadDetailResponseSchema.parse(JSON.parse(res.body)).pix;
    if (pix === null) throw new Error("pix missing");
    expect(pix.payments.map((payment) => payment.endToEndId)).toEqual([
      applied,
      duplicateOne,
      duplicateTwo,
    ]);
    expect(pix.reversals.map((reversal) => reversal.endToEndId)).toEqual([
      reversalLow,
      reversalHigh,
    ]);
  });
});
