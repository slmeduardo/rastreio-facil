import { randomUUID } from "node:crypto";
import {
  adminLoadDetailResponseSchema,
  type CreateMoneyRequest,
  type DriverActiveLoad,
  type Load,
  type MoneyRequest,
  moneyRequestListResponseSchema,
  moneyRequestSchema,
  RULES,
  type ShipperCredits,
  walletSchema,
} from "@rastreio/shared";
import { and, asc, count, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  adminActions,
  admins,
  driverWalletEntries,
  fraudFlags,
  loadOutcomeCorrections,
  loads,
  moneyRequests,
  notificationOutbox,
  pixChargeReversals,
  pixCharges,
  pixPayments,
  reserveFundEntries,
  rewardHoldDecisions,
  shipperCreditBalances,
  shipperCreditEntries,
  users,
} from "../db/schema.js";
import { NotificationOutboxService } from "../notifications/notification-outbox.service.js";
import { CashReconciliationService } from "../payments/cash-reconciliation.service.js";
import { PixProvider } from "../payments/pix-provider.js";
import { createAdmin, loginAdmin } from "../test/admin-fixtures.js";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
  mailsTo,
} from "../test/auth-fixtures.js";
import { insertCreditEntry } from "../test/load-fixtures.js";
import { createTestApp, getFakePixProvider, type TestApp } from "../test/test-app.js";
import { maskAdminEmail } from "./admin-masking.js";
import { MoneyRequestsService } from "./money-requests.service.js";

let testApp: TestApp;
let first: { id: string; email: string; token: string };
let second: { id: string; email: string; token: string };
let support: { id: string; email: string; token: string };

beforeAll(async () => {
  testApp = await createTestApp();
  const [firstAdmin, secondAdmin] = await Promise.all([
    createAdmin(testApp.app, "superadmin"),
    createAdmin(testApp.app, "superadmin"),
  ]);
  const [firstSession, secondSession, supportSession] = await Promise.all([
    loginAdmin(testApp.app, firstAdmin.admin),
    loginAdmin(testApp.app, secondAdmin.admin),
    createAdmin(testApp.app, "support").then((created) =>
      loginAdmin(testApp.app, created.admin).then((session) => ({ created, session })),
    ),
  ]);
  first = {
    id: firstAdmin.admin.id,
    email: firstAdmin.admin.email,
    token: firstSession.token,
  };
  second = {
    id: secondAdmin.admin.id,
    email: secondAdmin.admin.email,
    token: secondSession.token,
  };
  support = {
    id: supportSession.created.admin.id,
    email: supportSession.created.admin.email,
    token: supportSession.session.token,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await testApp.app.close();
});

function adminCall(
  token: string,
  method: "GET" | "POST",
  url: string,
  payload?: object,
  remoteAddress?: string,
) {
  return inject(testApp.app, {
    method,
    url,
    headers: { "x-admin-session": token },
    ...(payload === undefined ? {} : { payload }),
    ...(remoteAddress === undefined ? {} : { remoteAddress }),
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

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

async function createRequest(token: string, body: CreateMoneyRequest): Promise<MoneyRequest> {
  const res = await adminCall(token, "POST", "/admin/money-requests", body);
  expect(res.statusCode).toBe(201);
  expect(res.headers["cache-control"]).toBe("no-store");
  return moneyRequestSchema.parse(JSON.parse(res.body));
}

const approve = (token: string, id: string, payload: object = {}) =>
  adminCall(token, "POST", `/admin/money-requests/${id}/approve`, payload);
const reject = (token: string, id: string, payload: object = {}) =>
  adminCall(token, "POST", `/admin/money-requests/${id}/reject`, payload);
const cancel = (token: string, id: string, payload: object = {}) =>
  adminCall(token, "POST", `/admin/money-requests/${id}/cancel`, payload);
const execute = (token: string, id: string) =>
  adminCall(token, "POST", `/admin/money-requests/${id}/execute`, {});

async function actionsFor(requestId: string) {
  return testApp.db
    .select()
    .from(adminActions)
    .where(and(eq(adminActions.targetType, "money_request"), eq(adminActions.targetId, requestId)))
    .orderBy(asc(adminActions.at), asc(adminActions.id));
}

async function triggersOff(statement: ReturnType<typeof sql>): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(statement);
    await tx.execute(sql`set local session_replication_role = origin`);
  });
}

async function chargeOf(loadId: string) {
  const [charge] = await testApp.db
    .select()
    .from(pixCharges)
    .where(eq(pixCharges.loadId, loadId))
    .limit(1);
  if (!charge) throw new Error("load has no charge");
  return charge;
}

function randomEndToEndId(): string {
  return randomUUID().replaceAll("-", "");
}

async function insertPayment(
  chargeId: string,
  disposition: "applied" | "late" | "duplicate" | "amount_mismatch",
  amountCents: number,
): Promise<string> {
  const endToEndId = randomEndToEndId();
  await testApp.db.insert(pixPayments).values({
    chargeId,
    endToEndId,
    amountCents,
    disposition,
  });
  return endToEndId;
}

async function driverAvailable(driverId: string): Promise<number> {
  const [row] = await testApp.db.execute<{ cents: number }>(
    sql`select greatest(driver_available_cents(${driverId}::uuid), 0)::int as cents`,
  );
  return row?.cents ?? 0;
}

async function fundSum(): Promise<number> {
  const [row] = await testApp.db
    .select({ total: sql<string>`coalesce(sum(${reserveFundEntries.amountCents}), 0)::text` })
    .from(reserveFundEntries);
  return Number(row?.total ?? 0);
}

async function holdReward(loadId: string, driverId: string): Promise<void> {
  await testApp.db.insert(fraudFlags).values({
    kind: "mocked_location",
    dedupeKey: `mocked_location:${loadId}:${randomUUID()}`,
    loadId,
    userId: driverId,
  });
}

async function heldCompletedLoad() {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const loadId = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "closed",
  });
  await holdReward(loadId, driver.user.id);
  return { shipper, driver, loadId };
}

async function unprovenLoad(closedDaysAgo = 10) {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const loadId = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "tracking",
  });
  await triggersOff(sql`
    update loads
    set status = 'closed', outcome = 'unproven_delivery', closed_at = now() - ${closedDaysAgo} * interval '1 day'
    where id = ${loadId}
  `);
  return { shipper, driver, loadId };
}

async function expectReconciled(): Promise<void> {
  const row = await testApp.app.get(CashReconciliationService).run();
  expect(row).toMatchObject({ ok: true, creditMismatches: 0, shortfallCents: 0 });
}

async function drainUntilSent(rowId: string): Promise<void> {
  const outbox = testApp.app.get(NotificationOutboxService);
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const [row] = await testApp.db
      .select({ status: notificationOutbox.status })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, rowId));
    if (row?.status === "sent") return;
    if (row?.status === "failed") throw new Error("notification was marked failed");
    await outbox.drain();
  }
  throw new Error("notification was not sent");
}

describe("money requests access and list (AC-28.7)", () => {
  it("is superadmin only, behind the admin IP allowlist, and lists pending first", async () => {
    expectApiError(
      await adminCall(support.token, "GET", "/admin/money-requests"),
      403,
      "admin_forbidden",
    );
    expectApiError(
      await adminCall(support.token, "POST", "/admin/money-requests", {
        kind: "reserve_payout",
        reason: "sem permissão",
        userId: randomUUID(),
        amountCents: 100,
      }),
      403,
      "admin_forbidden",
    );
    expectApiError(
      await adminCall(first.token, "GET", "/admin/money-requests", undefined, "198.51.100.7"),
      404,
      "not_found",
    );

    const fresh = await unprovenLoad();
    const pending = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId: fresh.loadId,
      reason: "pedido pendente mais antigo",
    });
    const rejected = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId: (await unprovenLoad()).loadId,
      reason: "pedido mais novo recusado",
    });
    const rejectedRes = await reject(second.token, rejected.id, { reason: "não conferiu" });
    expect(rejectedRes.statusCode).toBe(200);
    const rejectedBody = moneyRequestSchema.parse(JSON.parse(rejectedRes.body));

    const res = await adminCall(first.token, "GET", "/admin/money-requests");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = moneyRequestListResponseSchema.parse(JSON.parse(res.body));
    const pendingIndex = body.requests.findIndex((row) => row.id === pending.id);
    const rejectedIndex = body.requests.findIndex((row) => row.id === rejected.id);
    expect(pendingIndex).toBeGreaterThan(-1);
    expect(rejectedIndex).toBeGreaterThan(-1);
    expect(pendingIndex).toBeLessThan(rejectedIndex);
    const [active] = await testApp.db
      .select({ total: count() })
      .from(admins)
      .where(and(eq(admins.role, "superadmin"), isNull(admins.disabledAt)));
    expect(body.superadminCount).toBe(active?.total ?? 0);
    expect(pending.requestedBy).toEqual({
      id: first.id,
      emailMasked: maskAdminEmail(first.email),
    });
    expect(rejectedBody.decidedBy).toEqual({
      id: second.id,
      emailMasked: maskAdminEmail(second.email),
    });

    expect((await cancel(first.token, pending.id, { reason: "limpeza" })).statusCode).toBe(200);
  });
});

describe("money requests approvals (AC-28.1)", () => {
  it("AC-28.1 with two superadmins the author cannot approve, the second approves and executes once", async () => {
    const { driver, loadId } = await unprovenLoad();
    const request = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId,
      reason: "motorista comprovou a entrega por outro meio",
    });
    expect(request).toMatchObject({
      kind: "outcome_correction",
      status: "pending",
      amountCents: RULES.DRIVER_REWARD_CENTS,
      target: { loadId },
      reason: "motorista comprovou a entrega por outro meio",
      driverMessage: null,
      notBefore: null,
      decidedBy: null,
      decidedAt: null,
      failureCode: null,
    });
    expect(request.requestedBy).toEqual({
      id: first.id,
      emailMasked: maskAdminEmail(first.email),
    });

    expectApiError(await approve(first.token, request.id), 409, "money_request_self_approval");
    expectApiError(
      await reject(first.token, request.id, { reason: "não posso recusar o meu" }),
      409,
      "money_request_self_approval",
    );

    const res = await approve(second.token, request.id, { reason: "entrega confirmada" });
    expect(res.statusCode).toBe(200);
    const executed = moneyRequestSchema.parse(JSON.parse(res.body));
    expect(executed).toMatchObject({
      id: request.id,
      status: "executed",
      decidedBy: { id: second.id, emailMasked: maskAdminEmail(second.email) },
      failureCode: null,
    });
    expect(executed.decidedAt).not.toBeNull();

    const [correction] = await testApp.db
      .select()
      .from(loadOutcomeCorrections)
      .where(eq(loadOutcomeCorrections.loadId, loadId));
    expect(correction).toMatchObject({ loadId, moneyRequestId: request.id });
    expect(await driverAvailable(driver.user.id)).toBe(0);

    const logs = await actionsFor(request.id);
    expect(logs.map((row) => row.action).sort()).toEqual([
      "money_request_approve",
      "money_request_create",
    ]);
    const approval = logs.find((row) => row.action === "money_request_approve");
    expect(approval).toMatchObject({
      targetType: "money_request",
      targetId: request.id,
      reason: "entrega confirmada",
      before: { id: request.id, status: "pending", amountCents: RULES.DRIVER_REWARD_CENTS },
      after: {
        id: request.id,
        kind: "outcome_correction",
        status: "executed",
        amountCents: RULES.DRIVER_REWARD_CENTS,
        loadId,
      },
    });
    await expectReconciled();
  });

  it("AC-28.1 rejects with a reason, lets any superadmin cancel, refuses a second pending request and requires bodies", async () => {
    const { loadId } = await unprovenLoad();
    const firstRequest = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId,
      reason: "pedido para recusar",
    });
    expectApiError(await reject(second.token, firstRequest.id, {}), 400, "invalid_body");
    const rejectedRes = await reject(second.token, firstRequest.id, { reason: "  sem prova  " });
    expect(rejectedRes.statusCode).toBe(200);
    const rejected = moneyRequestSchema.parse(JSON.parse(rejectedRes.body));
    expect(rejected).toMatchObject({
      status: "rejected",
      decidedBy: { id: second.id, emailMasked: maskAdminEmail(second.email) },
    });
    const rejectAction = (await actionsFor(firstRequest.id)).find(
      (row) => row.action === "money_request_reject",
    );
    expect(rejectAction).toMatchObject({
      reason: "sem prova",
      before: { status: "pending" },
      after: { status: "rejected" },
    });
    expectApiError(
      await cancel(first.token, firstRequest.id, { reason: "já recusado" }),
      409,
      "money_request_not_pending",
    );

    const secondRequest = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId,
      reason: "pedido para cancelar",
    });
    expectApiError(await cancel(first.token, secondRequest.id, {}), 400, "invalid_body");
    const cancelledRes = await cancel(first.token, secondRequest.id, { reason: "desisti" });
    expect(cancelledRes.statusCode).toBe(200);
    const cancelled = moneyRequestSchema.parse(JSON.parse(cancelledRes.body));
    expect(cancelled).toMatchObject({ status: "cancelled", decidedBy: { id: first.id } });
    const cancelAction = (await actionsFor(secondRequest.id)).find(
      (row) => row.action === "money_request_cancel",
    );
    expect(cancelAction).toMatchObject({ reason: "desisti", after: { status: "cancelled" } });
    expectApiError(await execute(first.token, secondRequest.id), 409, "money_request_not_pending");

    const duplicateLoad = await unprovenLoad();
    const pending = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId: duplicateLoad.loadId,
      reason: "primeiro pedido",
    });
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "outcome_correction",
        loadId: duplicateLoad.loadId,
        reason: "segundo pedido igual",
      }),
      409,
      "money_request_duplicate",
    );
    expect((await cancel(first.token, pending.id, { reason: "limpeza" })).statusCode).toBe(200);
  });

  it("AC-28.1 with one active superadmin sets notBefore 24 h, refuses early, then executes by the author", async () => {
    const soloCreated = await createAdmin(testApp.app, "superadmin");
    const soloSession = await loginAdmin(testApp.app, soloCreated.admin);
    const solo = {
      id: soloCreated.admin.id,
      email: soloCreated.admin.email,
      token: soloSession.token,
    };
    const others = await testApp.db
      .select({ id: admins.id })
      .from(admins)
      .where(and(eq(admins.role, "superadmin"), isNull(admins.disabledAt), ne(admins.id, solo.id)));
    const otherIds = others.map((row) => row.id);
    if (otherIds.length > 0) {
      await testApp.db
        .update(admins)
        .set({ disabledAt: sql`now()` })
        .where(inArray(admins.id, otherIds));
    }
    try {
      const { loadId } = await unprovenLoad();
      const request = await createRequest(solo.token, {
        kind: "outcome_correction",
        loadId,
        reason: "único superadmin",
      });
      expect(request.notBefore).not.toBeNull();
      const waitMs = Date.parse(request.notBefore ?? "") - Date.parse(request.createdAt ?? "");
      expect(waitMs).toBeGreaterThan(23.9 * 3_600_000);
      expect(waitMs).toBeLessThan(24.1 * 3_600_000);

      expectApiError(await execute(solo.token, request.id), 409, "money_request_too_early");
      const [stillPending] = await testApp.db
        .select({ status: moneyRequests.status })
        .from(moneyRequests)
        .where(eq(moneyRequests.id, request.id));
      expect(stillPending?.status).toBe("pending");

      await triggersOff(sql`
        update money_requests set not_before = now() - interval '1 minute' where id = ${request.id}
      `);
      const res = await execute(solo.token, request.id);
      expect(res.statusCode).toBe(200);
      const executed = moneyRequestSchema.parse(JSON.parse(res.body));
      expect(executed).toMatchObject({
        status: "executed",
        decidedBy: { id: solo.id, emailMasked: maskAdminEmail(solo.email) },
      });
      const logs = await actionsFor(request.id);
      expect(logs.map((row) => row.action).sort()).toEqual([
        "money_request_create",
        "money_request_execute",
      ]);
      expect(logs.find((row) => row.action === "money_request_execute")?.reason).toBe(
        "único superadmin",
      );
      await expectReconciled();
    } finally {
      if (otherIds.length > 0) {
        await testApp.db
          .update(admins)
          .set({ disabledAt: null })
          .where(inArray(admins.id, otherIds));
      }
    }
  });

  it("AC-28.1 expires pending requests after 7 days and refuses executing an expired one", async () => {
    const { loadId } = await unprovenLoad();
    const request = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId,
      reason: "vai vencer",
    });
    await triggersOff(sql`
      update money_requests set created_at = now() - interval '8 days' where id = ${request.id}
    `);
    expectApiError(
      await approve(second.token, request.id, { reason: "tarde" }),
      409,
      "money_request_not_pending",
    );
    const [stillPending] = await testApp.db
      .select({ status: moneyRequests.status })
      .from(moneyRequests)
      .where(eq(moneyRequests.id, request.id));
    expect(stillPending?.status).toBe("pending");

    const service = testApp.app.get(MoneyRequestsService);
    await service.expirePending();
    const [expired] = await testApp.db
      .select()
      .from(moneyRequests)
      .where(eq(moneyRequests.id, request.id));
    expect(expired).toMatchObject({ status: "expired", decidedBy: null });
    expect(expired?.decidedAt).toBeInstanceOf(Date);
    const decidedAt = expired?.decidedAt?.getTime();
    await service.expirePending();
    const [again] = await testApp.db
      .select()
      .from(moneyRequests)
      .where(eq(moneyRequests.id, request.id));
    expect(again).toMatchObject({ status: "expired", decidedBy: null });
    expect(again?.decidedAt?.getTime()).toBe(decidedAt);
  });
});

describe("reward hold decisions (AC-28.2)", () => {
  it("AC-28.2 release frees the reward at once, sends reward_released even with notices off and refuses a decided review", async () => {
    const { driver, loadId } = await heldCompletedLoad();
    await testApp.db
      .update(users)
      .set({ notifyByEmail: false })
      .where(eq(users.id, driver.user.id));
    expect(await driverAvailable(driver.user.id)).toBe(0);

    const before = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    expect(before.statusCode).toBe(200);
    const beforeBody = adminLoadDetailResponseSchema.parse(JSON.parse(before.body));
    expect(beforeBody.moneyActions.rewardHoldOpen).toBe(true);

    const request = await createRequest(first.token, {
      kind: "reward_hold_decision",
      loadId,
      decision: "release",
      reason: "localização real confirmada",
    });
    expect(request.amountCents).toBe(RULES.DRIVER_REWARD_CENTS);
    const res = await approve(second.token, request.id, { reason: "liberar prêmio" });
    expect(res.statusCode).toBe(200);

    const [decision] = await testApp.db
      .select()
      .from(rewardHoldDecisions)
      .where(eq(rewardHoldDecisions.loadId, loadId));
    expect(decision).toMatchObject({
      loadId,
      moneyRequestId: request.id,
      decision: "release",
    });
    expect(await driverAvailable(driver.user.id)).toBe(RULES.DRIVER_REWARD_CENTS);
    const walletRes = await userCall(driver.token, "GET", "/driver/wallet");
    expect(walletRes.statusCode).toBe(200);
    const wallet = walletSchema.parse(JSON.parse(walletRes.body));
    expect(wallet).toMatchObject({
      availableCents: RULES.DRIVER_REWARD_CENTS,
      pendingCents: 0,
    });

    const [notice] = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(
        and(eq(notificationOutbox.loadId, loadId), eq(notificationOutbox.kind, "reward_released")),
      );
    expect(notice).toMatchObject({
      userId: driver.user.id,
      kind: "reward_released",
      dedupeKey: `reward_released:${loadId}`,
    });
    if (!notice) throw new Error("reward_released row missing");
    await drainUntilSent(notice.id);
    const mails = mailsTo(testApp.app, driver.email).filter(
      (mail) => mail.subject === "Prêmio liberado",
    );
    expect(mails).toHaveLength(1);
    expect(mails[0]?.text).toContain("R$ 7,00");
    expect(mails[0]?.text).toContain("já está disponível para saque");

    const after = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const afterBody = adminLoadDetailResponseSchema.parse(JSON.parse(after.body));
    expect(afterBody.moneyActions.rewardHoldOpen).toBe(false);

    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "reward_hold_decision",
        loadId,
        decision: "forfeit",
        driverMessage: "tarde demais",
        reason: "já decidida",
      }),
      409,
      "money_request_invalid_target",
    );
    await expectReconciled();
  });

  it("AC-28.2 forfeit debits the reward, keeps available non-negative and emails the driver message even with notices off", async () => {
    const { driver, loadId } = await heldCompletedLoad();
    await testApp.db
      .update(users)
      .set({ notifyByEmail: false })
      .where(eq(users.id, driver.user.id));
    const driverMessage = "A localização não conferiu com a rota.";
    const request = await createRequest(first.token, {
      kind: "reward_hold_decision",
      loadId,
      decision: "forfeit",
      driverMessage,
      reason: "localização simulada",
    });
    expect(request).toMatchObject({
      amountCents: RULES.DRIVER_REWARD_CENTS,
      driverMessage,
    });
    const res = await approve(second.token, request.id, { reason: "reter prêmio" });
    expect(res.statusCode).toBe(200);

    const entries = await testApp.db
      .select()
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.loadId, loadId));
    expect(entries.map((entry) => [entry.kind, entry.amountCents]).sort()).toEqual([
      ["reward", RULES.DRIVER_REWARD_CENTS],
      ["reward_forfeit", -RULES.DRIVER_REWARD_CENTS],
    ]);
    const available = await driverAvailable(driver.user.id);
    expect(available).toBe(0);
    expect(available).toBeGreaterThanOrEqual(0);
    const walletRes = await userCall(driver.token, "GET", "/driver/wallet");
    const wallet = walletSchema.parse(JSON.parse(walletRes.body));
    expect(wallet).toMatchObject({ availableCents: 0, pendingCents: 0 });
    const forfeitEntry = wallet.history.find((entry) => entry.kind === "reward_forfeit");
    expect(forfeitEntry).toMatchObject({
      kind: "reward_forfeit",
      amountCents: -RULES.DRIVER_REWARD_CENTS,
      heldUntil: null,
    });
    expect(Date.parse(forfeitEntry?.availableAt ?? "")).toBeLessThanOrEqual(Date.now() + 5_000);

    const [notice] = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(
        and(eq(notificationOutbox.loadId, loadId), eq(notificationOutbox.kind, "reward_forfeited")),
      );
    expect(notice).toMatchObject({
      userId: driver.user.id,
      kind: "reward_forfeited",
      dedupeKey: `reward_forfeited:${loadId}`,
    });
    if (!notice) throw new Error("reward_forfeited row missing");
    await drainUntilSent(notice.id);
    const mails = mailsTo(testApp.app, driver.email).filter(
      (mail) => mail.subject === "Prêmio retido",
    );
    expect(mails).toHaveLength(1);
    expect(mails[0]?.text).toContain(driverMessage);
    expect(mails[0]?.text).toContain("R$ 7,00");
    expect(mails[0]?.text.endsWith("Se discordar, responda este e-mail.")).toBe(true);

    const logs = await actionsFor(request.id);
    const logged = JSON.stringify(logs);
    expect(logged).not.toContain(driverMessage);
    expect(logged).not.toContain(driver.email);
    expect(logged).not.toContain("Pix");
    await expectReconciled();
  });

  it("AC-28.2 refuses a review with no hold, an expired review or a load that is not completed", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const noHold = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "reward_hold_decision",
        loadId: noHold,
        decision: "release",
        reason: "sem análise",
      }),
      409,
      "money_request_invalid_target",
    );

    const expiredLoad = await heldCompletedLoad();
    await triggersOff(sql`
      update reward_holds set created_at = now() - interval '8 days' where load_id = ${expiredLoad.loadId}
    `);
    await triggersOff(sql`
      update driver_wallet_entries
      set available_at = now() - interval '1 day'
      where load_id = ${expiredLoad.loadId}
    `);
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "reward_hold_decision",
        loadId: expiredLoad.loadId,
        decision: "release",
        reason: "análise vencida",
      }),
      409,
      "money_request_invalid_target",
    );

    const paid = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "reward_hold_decision",
        loadId: paid,
        decision: "release",
        reason: "não concluída",
      }),
      409,
      "money_request_invalid_target",
    );
  });
});

describe("pix refunds (AC-28.3)", () => {
  async function duplicatePaymentFixture() {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "payment_expired",
    });
    const charge = await chargeOf(loadId);
    const paymentId = await insertPayment(charge.id, "duplicate", RULES.LOAD_PRICE_CENTS);
    return { shipper, loadId, charge, paymentId };
  }

  it("AC-28.3 refunds a duplicate once with a stable refundId, records the support reversal and refuses a second one", async () => {
    const { loadId, charge, paymentId } = await duplicatePaymentFixture();
    const before = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const beforeBody = adminLoadDetailResponseSchema.parse(JSON.parse(before.body));
    expect(beforeBody.moneyActions.refundablePayments).toEqual([
      { endToEndId: paymentId, amountCents: RULES.LOAD_PRICE_CENTS },
    ]);

    const request = await createRequest(first.token, {
      kind: "pix_refund",
      paymentEndToEndId: paymentId,
      reason: "Pix em duplicidade",
    });
    expect(request.amountCents).toBe(RULES.LOAD_PRICE_CENTS);
    expectApiError(
      await adminCall(second.token, "POST", "/admin/money-requests", {
        kind: "pix_refund",
        paymentEndToEndId: paymentId,
        reason: "outro pedido igual",
      }),
      409,
      "money_request_duplicate",
    );

    const provider = testApp.app.get(PixProvider);
    const spy = vi.spyOn(provider, "refundPayment");
    const res = await approve(second.token, request.id, { reason: "devolver duplicata" });
    expect(res.statusCode).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(paymentId, RULES.LOAD_PRICE_CENTS, request.id);

    const reversals = await testApp.db
      .select()
      .from(pixChargeReversals)
      .where(eq(pixChargeReversals.moneyRequestId, request.id));
    expect(reversals).toHaveLength(1);
    const reversal = reversals[0];
    expect(reversal).toMatchObject({
      chargeId: charge.id,
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "refund",
      origin: "support",
      paymentEndToEndId: paymentId,
      moneyRequestId: request.id,
    });
    expect(reversal?.endToEndId).toMatch(/^[A-Za-z0-9]{1,64}$/);
    await expect(
      provider.refundPayment(paymentId, RULES.LOAD_PRICE_CENTS, request.id),
    ).resolves.toBe(reversal?.endToEndId);

    const detail = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const detailBody = adminLoadDetailResponseSchema.parse(JSON.parse(detail.body));
    expect(detailBody.pix).toMatchObject({ unreturnedExtraCents: 0 });
    expect(detailBody.pix?.payments).toMatchObject([
      { endToEndId: paymentId, disposition: "duplicate", refunded: true },
    ]);
    expect(detailBody.moneyActions.refundablePayments).toEqual([]);

    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "pix_refund",
        paymentEndToEndId: paymentId,
        reason: "segunda devolução",
      }),
      409,
      "money_request_invalid_target",
    );
    await expectReconciled();
  });

  it("AC-28.3 marks the request failed and answers 502 when the provider rejects, writing nothing", async () => {
    const { charge, paymentId } = await duplicatePaymentFixture();
    const request = await createRequest(first.token, {
      kind: "pix_refund",
      paymentEndToEndId: paymentId,
      reason: "Pix em duplicidade",
    });
    const provider = getFakePixProvider(testApp.app);
    const spy = vi.spyOn(provider, "refundPayment");
    provider.failNextRefund("rejected");

    const res = await approve(second.token, request.id, { reason: "devolver duplicata" });
    expectApiError(res, 502, "provider_unavailable");
    expect(spy).toHaveBeenCalledWith(paymentId, RULES.LOAD_PRICE_CENTS, request.id);

    const [failed] = await testApp.db
      .select()
      .from(moneyRequests)
      .where(eq(moneyRequests.id, request.id));
    expect(failed).toMatchObject({
      status: "failed",
      failureCode: "provider_refused",
      decidedBy: second.id,
    });
    expect(failed?.decidedAt).toBeInstanceOf(Date);
    const reversals = await testApp.db
      .select()
      .from(pixChargeReversals)
      .where(eq(pixChargeReversals.paymentEndToEndId, paymentId));
    expect(reversals).toEqual([]);
    const reversalsForCharge = await testApp.db
      .select()
      .from(pixChargeReversals)
      .where(eq(pixChargeReversals.chargeId, charge.id));
    expect(reversalsForCharge).toEqual([]);

    const logs = await actionsFor(request.id);
    expect(logs.map((row) => row.action).sort()).toEqual([
      "money_request_approve",
      "money_request_create",
    ]);
    const failedAction = logs.find((row) => row.action === "money_request_approve");
    expect(failedAction).toMatchObject({
      before: { id: request.id, status: "pending" },
      after: { id: request.id, status: "failed" },
    });
    expectApiError(await execute(first.token, request.id), 409, "money_request_not_pending");
    await expectReconciled();
  });

  it.each(["unavailable", "timeout"] as const)(
    "AC-28.3 keeps the request pending and answers 502 when the provider is %s, then retries with the same refundId and amount",
    async (failure) => {
      const { charge, paymentId } = await duplicatePaymentFixture();
      const request = await createRequest(first.token, {
        kind: "pix_refund",
        paymentEndToEndId: paymentId,
        reason: "Pix em duplicidade",
      });
      const provider = getFakePixProvider(testApp.app);
      const spy = vi.spyOn(provider, "refundPayment");
      provider.failNextRefund(failure);

      const firstAttempt = await approve(second.token, request.id, {
        reason: "devolver duplicata",
      });
      expectApiError(firstAttempt, 502, "provider_unavailable");
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy).toHaveBeenCalledWith(paymentId, RULES.LOAD_PRICE_CENTS, request.id);

      const [pending] = await testApp.db
        .select()
        .from(moneyRequests)
        .where(eq(moneyRequests.id, request.id));
      expect(pending).toMatchObject({
        status: "pending",
        decidedBy: null,
        decidedAt: null,
        failureCode: null,
      });
      expect(
        await testApp.db
          .select()
          .from(pixChargeReversals)
          .where(eq(pixChargeReversals.chargeId, charge.id)),
      ).toEqual([]);
      expect((await actionsFor(request.id)).map((row) => row.action)).toEqual([
        "money_request_create",
      ]);

      const retry = await approve(second.token, request.id, { reason: "devolver duplicata" });
      expect(retry.statusCode).toBe(200);
      expect(spy).toHaveBeenCalledTimes(2);
      expect(spy).toHaveBeenNthCalledWith(1, paymentId, RULES.LOAD_PRICE_CENTS, request.id);
      expect(spy).toHaveBeenNthCalledWith(2, paymentId, RULES.LOAD_PRICE_CENTS, request.id);

      const [executed] = await testApp.db
        .select()
        .from(moneyRequests)
        .where(eq(moneyRequests.id, request.id));
      expect(executed).toMatchObject({ status: "executed", failureCode: null });
      expect(
        await testApp.db
          .select()
          .from(pixChargeReversals)
          .where(eq(pixChargeReversals.moneyRequestId, request.id)),
      ).toMatchObject([
        {
          chargeId: charge.id,
          amountCents: RULES.LOAD_PRICE_CENTS,
          origin: "support",
          paymentEndToEndId: paymentId,
        },
      ]);
      await expectReconciled();
    },
  );
});

describe("credit refunds (AC-28.4)", () => {
  it("AC-28.4 refunds the load credit by Pix, zeros the balance with a refunded entry and refuses a second request", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "closed",
    });
    const charge = await chargeOf(loadId);
    const appliedPaymentId = await insertPayment(charge.id, "applied", RULES.LOAD_PRICE_CENTS);
    await insertCreditEntry(testApp.db, {
      shipperId: shipper.user.id,
      loadId,
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
    });

    const beforeDetail = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const beforeBody = adminLoadDetailResponseSchema.parse(JSON.parse(beforeDetail.body));
    expect(beforeBody.moneyActions.refundableCreditCents).toBe(RULES.LOAD_PRICE_CENTS);

    const request = await createRequest(first.token, {
      kind: "credit_refund",
      loadId,
      reason: "devolver crédito em Pix",
    });
    expect(request.amountCents).toBe(RULES.LOAD_PRICE_CENTS);
    const provider = testApp.app.get(PixProvider);
    const spy = vi.spyOn(provider, "refundPayment");
    const res = await approve(second.token, request.id, { reason: "crédito de carga cancelada" });
    expect(res.statusCode).toBe(200);
    expect(spy).toHaveBeenCalledWith(appliedPaymentId, RULES.LOAD_PRICE_CENTS, request.id);

    const entries = await testApp.db
      .select()
      .from(shipperCreditEntries)
      .where(eq(shipperCreditEntries.loadId, loadId));
    expect(entries.map((entry) => [entry.kind, entry.amountCents])).toEqual([
      ["cancelled", RULES.LOAD_PRICE_CENTS],
      ["refunded", -RULES.LOAD_PRICE_CENTS],
    ]);
    expect(entries[1]).toMatchObject({ moneyRequestId: request.id });
    const [balance] = await testApp.db
      .select()
      .from(shipperCreditBalances)
      .where(eq(shipperCreditBalances.shipperId, shipper.user.id));
    expect(balance?.balanceCents).toBe(0);

    const creditsRes = await userCall(shipper.token, "GET", "/credits");
    expect(creditsRes.statusCode).toBe(200);
    const credits = creditsRes.json<ShipperCredits>();
    expect(credits.balanceCents).toBe(0);
    expect(credits.entries.map((entry) => [entry.kind, entry.amountCents])).toEqual([
      ["refunded", -RULES.LOAD_PRICE_CENTS],
      ["cancelled", RULES.LOAD_PRICE_CENTS],
    ]);
    expect(credits.entries[0]?.load?.id).toBe(loadId);

    const [reversal] = await testApp.db
      .select()
      .from(pixChargeReversals)
      .where(eq(pixChargeReversals.moneyRequestId, request.id));
    expect(reversal).toMatchObject({
      chargeId: charge.id,
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "refund",
      origin: "support",
      paymentEndToEndId: appliedPaymentId,
      moneyRequestId: request.id,
    });

    const afterDetail = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const afterBody = adminLoadDetailResponseSchema.parse(JSON.parse(afterDetail.body));
    expect(afterBody.moneyActions.refundableCreditCents).toBe(0);

    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "credit_refund",
        loadId,
        reason: "segunda devolução",
      }),
      409,
      "money_request_invalid_target",
    );
    await expectReconciled();
  });
});

describe("reserve payouts (AC-28.5)", () => {
  it("AC-28.5 pays R$ 30 from a R$ 50 fund, refuses a second R$ 30 at execution and credits a shipper", async () => {
    const seedShipper = await newUser("shipper");
    const seedLoadId = await insertLoad(testApp.db, {
      shipperId: seedShipper.user.id,
      status: "awaiting_payment",
    });
    const originalReserve = await testApp.db.select().from(reserveFundEntries);
    const originalBalances = await testApp.db.select().from(shipperCreditBalances);
    const payoutRequestIds: string[] = [];
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.delete(reserveFundEntries);
      await tx.insert(reserveFundEntries).values({
        loadId: seedLoadId,
        kind: "load_completion",
        amountCents: 5_000,
      });
      await tx.execute(sql`set local session_replication_role = origin`);
    });
    try {
      expect(await fundSum()).toBe(5_000);
      const driverA = await newUser("driver");
      const driverB = await newUser("driver");
      const shipper = await newUser("shipper");

      const requestA = await createRequest(first.token, {
        kind: "reserve_payout",
        userId: driverA.user.id,
        amountCents: 3_000,
        reason: "pagamento do fundo",
      });
      const requestB = await createRequest(first.token, {
        kind: "reserve_payout",
        userId: driverB.user.id,
        amountCents: 3_000,
        reason: "segundo pedido",
      });
      payoutRequestIds.push(requestA.id, requestB.id);

      const paidA = await approve(second.token, requestA.id, { reason: "aprovar ajuda" });
      expect(paidA.statusCode).toBe(200);
      expect(await fundSum()).toBe(2_000);
      expect(await driverAvailable(driverA.user.id)).toBe(3_000);
      const walletRes = await userCall(driverA.token, "GET", "/driver/wallet");
      expect(walletRes.statusCode).toBe(200);
      const wallet = walletSchema.parse(JSON.parse(walletRes.body));
      expect(wallet).toMatchObject({ availableCents: 3_000, pendingCents: 0 });
      const credit = wallet.history.find((entry) => entry.kind === "reserve_credit");
      expect(credit).toMatchObject({
        kind: "reserve_credit",
        amountCents: 3_000,
        heldUntil: null,
      });
      expect(Date.parse(credit?.availableAt ?? "")).toBeLessThanOrEqual(Date.now() + 5_000);

      expectApiError(
        await approve(second.token, requestB.id, { reason: "aprovar o segundo" }),
        409,
        "money_request_invalid_target",
      );
      const [stillPending] = await testApp.db
        .select()
        .from(moneyRequests)
        .where(eq(moneyRequests.id, requestB.id));
      expect(stillPending).toMatchObject({ status: "pending", decidedBy: null });

      const shipperRequest = await createRequest(first.token, {
        kind: "reserve_payout",
        userId: shipper.user.id,
        amountCents: 1_000,
        reason: "crédito do fundo",
      });
      payoutRequestIds.push(shipperRequest.id);
      expect((await approve(second.token, shipperRequest.id)).statusCode).toBe(200);
      expect(await fundSum()).toBe(1_000);
      const creditsRes = await userCall(shipper.token, "GET", "/credits");
      const credits = creditsRes.json<ShipperCredits>();
      expect(credits.balanceCents).toBe(1_000);
      expect(credits.entries).toMatchObject([
        { kind: "reserve_credit", amountCents: 1_000, load: null },
      ]);
      expect((await cancel(first.token, requestB.id, { reason: "sem saldo" })).statusCode).toBe(
        200,
      );
      await expectReconciled();
    } finally {
      await testApp.db.transaction(async (tx) => {
        await tx.execute(sql`set local session_replication_role = replica`);
        if (payoutRequestIds.length > 0) {
          await tx
            .delete(driverWalletEntries)
            .where(inArray(driverWalletEntries.moneyRequestId, payoutRequestIds));
          await tx
            .delete(shipperCreditEntries)
            .where(inArray(shipperCreditEntries.moneyRequestId, payoutRequestIds));
        }
        await tx.delete(reserveFundEntries);
        if (originalReserve.length > 0) {
          await tx.insert(reserveFundEntries).values(originalReserve);
        }
        await tx.delete(shipperCreditBalances);
        if (originalBalances.length > 0) {
          await tx.insert(shipperCreditBalances).values(originalBalances);
        }
        await tx.execute(sql`set local session_replication_role = origin`);
      });
    }
  });

  it("AC-28.5 refuses a payout target outside R$ 0,01–R$ 100 or above the fund", async () => {
    const driver = await newUser("driver");
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "reserve_payout",
        userId: driver.user.id,
        amountCents: 0,
        reason: "valor zero",
      }),
      400,
      "invalid_body",
    );
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "reserve_payout",
        userId: driver.user.id,
        amountCents: RULES.RESERVE_PAYOUT_MAX_CENTS + 1,
        reason: "acima do limite",
      }),
      400,
      "invalid_body",
    );
    const fund = await fundSum();
    const tooMuch = Math.min(fund + 1, RULES.RESERVE_PAYOUT_MAX_CENTS);
    if (tooMuch >= 1 && tooMuch > fund) {
      expectApiError(
        await adminCall(first.token, "POST", "/admin/money-requests", {
          kind: "reserve_payout",
          userId: driver.user.id,
          amountCents: tooMuch,
          reason: "acima do fundo",
        }),
        409,
        "money_request_invalid_target",
      );
    }
  });
});

describe("outcome corrections (AC-28.6)", () => {
  it("AC-28.6 corrects an unproven delivery with 7-day reward, reserve, timeline, last result and refuses a second correction", async () => {
    const { shipper, driver, loadId } = await unprovenLoad(10);
    const beforeDetail = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const beforeBody = adminLoadDetailResponseSchema.parse(JSON.parse(beforeDetail.body));
    expect(beforeBody.moneyActions.canCorrectOutcome).toBe(true);

    const request = await createRequest(first.token, {
      kind: "outcome_correction",
      loadId,
      reason: "motorista provou a entrega por outro meio",
    });
    expect(request.amountCents).toBe(RULES.DRIVER_REWARD_CENTS);
    const res = await approve(second.token, request.id, { reason: "entrega confirmada" });
    expect(res.statusCode).toBe(200);

    const [load] = await testApp.db.select().from(loads).where(eq(loads.id, loadId));
    expect(load).toMatchObject({ status: "closed", outcome: "unproven_delivery" });
    const [reward] = await testApp.db
      .select()
      .from(driverWalletEntries)
      .where(
        and(
          eq(driverWalletEntries.loadId, loadId),
          eq(driverWalletEntries.kind, "reward_correction"),
        ),
      );
    expect(reward).toMatchObject({
      driverId: driver.user.id,
      kind: "reward_correction",
      amountCents: RULES.DRIVER_REWARD_CENTS,
    });
    const waitMs = (reward?.availableAt.getTime() ?? 0) - Date.now();
    expect(waitMs).toBeGreaterThan(6.9 * 24 * 3_600_000);
    expect(waitMs).toBeLessThan(7.1 * 24 * 3_600_000);
    expect(await driverAvailable(driver.user.id)).toBe(0);

    const walletRes = await userCall(driver.token, "GET", "/driver/wallet");
    const wallet = walletSchema.parse(JSON.parse(walletRes.body));
    expect(wallet).toMatchObject({
      availableCents: 0,
      pendingCents: RULES.DRIVER_REWARD_CENTS,
    });
    const correctionEntry = wallet.history.find((entry) => entry.kind === "reward_correction");
    expect(correctionEntry).toMatchObject({
      kind: "reward_correction",
      amountCents: RULES.DRIVER_REWARD_CENTS,
      heldUntil: null,
    });
    expect(Date.parse(correctionEntry?.availableAt ?? "")).toBeGreaterThan(
      Date.now() + 6.9 * 24 * 3_600_000,
    );

    const [reserve] = await testApp.db
      .select()
      .from(reserveFundEntries)
      .where(eq(reserveFundEntries.loadId, loadId));
    expect(reserve).toMatchObject({
      kind: "load_completion",
      amountCents: RULES.RESERVE_FUND_CENTS_PER_LOAD,
    });

    const lastRes = await userCall(driver.token, "GET", "/driver/load");
    expect(lastRes.statusCode).toBe(200);
    const active = lastRes.json<DriverActiveLoad>();
    expect(active.load).toBeNull();
    expect(active.lastResult).toMatchObject({
      loadId,
      outcome: "unproven_delivery",
      correctedBySupport: true,
      rewardCents: RULES.DRIVER_REWARD_CENTS,
    });
    const lastWaitMs =
      Date.parse(active.lastResult?.availableAt ?? "") -
      Date.parse(active.lastResult?.endedAt ?? "");
    expect(lastWaitMs).toBeGreaterThan(6.9 * 24 * 3_600_000);

    const detailRes = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const detail = adminLoadDetailResponseSchema.parse(JSON.parse(detailRes.body));
    expect(detail.load).toMatchObject({ status: "closed", outcome: "unproven_delivery" });
    expect(detail.timeline).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "outcome_corrected" }),
        expect.objectContaining({ kind: "closed" }),
      ]),
    );
    expect(detail.moneyActions).toMatchObject({
      rewardHoldOpen: false,
      refundablePayments: [],
      refundableCreditCents: 0,
      canCorrectOutcome: false,
    });

    const shipperLoadRes = await userCall(shipper.token, "GET", `/loads/${loadId}`);
    expect(shipperLoadRes.statusCode).toBe(200);
    const shipperLoad = shipperLoadRes.json<Load>();
    expect(shipperLoad.id).toBe(loadId);
    expect(shipperLoad.timeline.some((event) => event.kind === "outcome_corrected")).toBe(true);

    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "outcome_correction",
        loadId,
        reason: "repetida",
      }),
      409,
      "money_request_invalid_target",
    );
    await expectReconciled();
  });

  it("AC-28.6 refuses corrections for completed loads, older than 90 days or open loads", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const completed = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "outcome_correction",
        loadId: completed,
        reason: "concluída",
      }),
      409,
      "money_request_invalid_target",
    );
    const oldLoad = await unprovenLoad(91);
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "outcome_correction",
        loadId: oldLoad.loadId,
        reason: "mais de 90 dias",
      }),
      409,
      "money_request_invalid_target",
    );
    const open = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "tracking",
    });
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "outcome_correction",
        loadId: open,
        reason: "ainda aberta",
      }),
      409,
      "money_request_invalid_target",
    );
  });
});

describe("money actions panel guards (part 28 security follow-up)", () => {
  it("caps refundableCreditCents by the applied payment minus what was already reversed", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "closed",
    });
    const charge = await chargeOf(loadId);
    await insertPayment(charge.id, "applied", 700);
    await insertCreditEntry(testApp.db, {
      shipperId: shipper.user.id,
      loadId,
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
    });

    const firstDetail = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    expect(firstDetail.statusCode).toBe(200);
    const firstBody = adminLoadDetailResponseSchema.parse(JSON.parse(firstDetail.body));
    expect(firstBody.moneyActions.refundableCreditCents).toBe(700);

    await testApp.db.insert(pixChargeReversals).values({
      chargeId: charge.id,
      endToEndId: randomEndToEndId(),
      amountCents: 200,
      reason: "refund",
      origin: "webhook",
    });
    const secondDetail = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    const secondBody = adminLoadDetailResponseSchema.parse(JSON.parse(secondDetail.body));
    expect(secondBody.moneyActions.refundableCreditCents).toBe(500);

    const request = await createRequest(first.token, {
      kind: "credit_refund",
      loadId,
      reason: "crédito limitado ao Pix aplicado",
    });
    expect(request.amountCents).toBe(500);
  });

  it("hides refundablePayments and refuses pix_refund on an ambiguous MED charge", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const charge = await chargeOf(loadId);
    await insertPayment(charge.id, "applied", RULES.LOAD_PRICE_CENTS);
    const duplicateId = await insertPayment(charge.id, "duplicate", RULES.LOAD_PRICE_CENTS);
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: charge.id,
      endToEndId: randomEndToEndId(),
      amountCents: 500,
      reason: "med",
      origin: "webhook",
    });

    const detail = await adminCall(second.token, "GET", `/admin/loads/${loadId}`);
    expect(detail.statusCode).toBe(200);
    const body = adminLoadDetailResponseSchema.parse(JSON.parse(detail.body));
    expect(body.pix?.medAmbiguous).toBe(true);
    expect(body.moneyActions.refundablePayments).toEqual([]);

    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "pix_refund",
        paymentEndToEndId: duplicateId,
        reason: "MED ambíguo",
      }),
      409,
      "money_request_invalid_target",
    );
  });

  it("turns canCorrectOutcome false and refuses the correction when the load Pix was returned", async () => {
    const medLoad = await unprovenLoad(10);
    const medCharge = await chargeOf(medLoad.loadId);
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: medCharge.id,
      endToEndId: randomEndToEndId(),
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "med",
      origin: "webhook",
    });
    const medDetail = await adminCall(second.token, "GET", `/admin/loads/${medLoad.loadId}`);
    const medBody = adminLoadDetailResponseSchema.parse(JSON.parse(medDetail.body));
    expect(medBody.pix?.returned).toBe(true);
    expect(medBody.moneyActions.canCorrectOutcome).toBe(false);
    expectApiError(
      await adminCall(first.token, "POST", "/admin/money-requests", {
        kind: "outcome_correction",
        loadId: medLoad.loadId,
        reason: "Pix voltou por MED",
      }),
      409,
      "money_request_invalid_target",
    );

    const refundedLoad = await unprovenLoad(10);
    const refundedCharge = await chargeOf(refundedLoad.loadId);
    await insertPayment(refundedCharge.id, "duplicate", 700);
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: refundedCharge.id,
      endToEndId: randomEndToEndId(),
      amountCents: 900,
      reason: "refund",
      origin: "webhook",
    });
    const refundedDetail = await adminCall(
      second.token,
      "GET",
      `/admin/loads/${refundedLoad.loadId}`,
    );
    const refundedBody = adminLoadDetailResponseSchema.parse(JSON.parse(refundedDetail.body));
    expect(refundedBody.pix?.returned).toBe(true);
    expect(refundedBody.moneyActions.canCorrectOutcome).toBe(false);

    const extraOnly = await unprovenLoad(10);
    const extraCharge = await chargeOf(extraOnly.loadId);
    const extraDuplicateId = await insertPayment(extraCharge.id, "duplicate", 700);
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: extraCharge.id,
      endToEndId: randomEndToEndId(),
      amountCents: 700,
      reason: "refund",
      origin: "webhook",
      paymentEndToEndId: extraDuplicateId,
    });
    const extraDetail = await adminCall(second.token, "GET", `/admin/loads/${extraOnly.loadId}`);
    const extraBody = adminLoadDetailResponseSchema.parse(JSON.parse(extraDetail.body));
    expect(extraBody.pix?.returned).toBe(false);
    expect(extraBody.moneyActions.canCorrectOutcome).toBe(true);
  });
});
