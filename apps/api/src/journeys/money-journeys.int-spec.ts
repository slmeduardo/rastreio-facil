import { randomInt, randomUUID } from "node:crypto";
import {
  type AuthResponse,
  CURRENT_TERMS_VERSION,
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverActiveLoad,
  type DriverLoadPreview,
  isValidCpf,
  type Load,
  type LoadQuote,
  RULES,
  type SendPointsResponse,
  type UserRole,
  VERIFY_EMAIL_PATH,
  type Wallet,
} from "@rastreio/shared";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deliveryReceipts,
  driverWalletEntries,
  loadCodes,
  loads,
  pixCharges,
  pixPayments,
  shipperCreditEntries,
  withdrawals,
} from "../db/schema.js";
import { LoadClosingService } from "../loads/load-closing.service.js";
import { LoadPaymentsService } from "../loads/load-payments.service.js";
import type { PixWebhookRequest } from "../payments/pix-provider.js";
import {
  expectApiError,
  inject,
  mailsTo,
  tokenFromMail,
  uniqueEmail,
} from "../test/auth-fixtures.js";
import { createTestApp, getFakePixProvider, type TestApp } from "../test/test-app.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const PASSWORD = "journey strong password";
const PICKUP = { address: "Rua A, 1", lat: -23.55, lng: -46.63 };
const DROPOFF = { address: "Rua B, 2", lat: -22.9, lng: -43.2 };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");

const fakePix = () => getFakePixProvider(testApp.app);

function call(
  token: string | null,
  method: "GET" | "POST" | "PATCH",
  url: string,
  payload?: object,
) {
  const headers = token === null ? {} : { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

async function signupUser(role: UserRole) {
  const email = uniqueEmail();
  const name = role === "shipper" ? "Transportes Jornada" : "Marina";
  const res = await inject(testApp.app, {
    method: "POST",
    url: "/auth/signup",
    payload: {
      name,
      email,
      password: PASSWORD,
      role,
      acceptedTermsVersion: CURRENT_TERMS_VERSION,
    },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json<AuthResponse>();
  return { id: body.user.id, email, token: body.token };
}

function syntheticCpf(): string {
  const base = String(randomInt(100_000_000, 999_999_999));
  for (let tail = 0; tail < 100; tail++) {
    const cpf = base + String(tail).padStart(2, "0");
    if (isValidCpf(cpf)) return cpf;
  }
  throw new Error("no check digits");
}

async function createLoad(token: string): Promise<Load> {
  const quoteRes = await call(token, "GET", "/loads/quote");
  expect(quoteRes.statusCode).toBe(200);
  const quote = quoteRes.json<LoadQuote>();
  const res = await call(token, "POST", "/loads", {
    requestId: randomUUID(),
    pickup: PICKUP,
    dropoff: DROPOFF,
    expectedPixTotalCents: quote.pixTotalCents,
  });
  expect(res.statusCode).toBe(201);
  return res.json<Load>();
}

async function issuedCharge(loadId: string) {
  const [charge] = await testApp.db
    .select({
      id: pixCharges.id,
      providerChargeId: pixCharges.providerChargeId,
      totalCents: pixCharges.totalCents,
    })
    .from(pixCharges)
    .where(eq(pixCharges.loadId, loadId));
  if (!charge?.providerChargeId) throw new Error("load has no issued Pix charge");
  return {
    id: charge.id,
    providerChargeId: charge.providerChargeId,
    totalCents: charge.totalCents,
  };
}

function deliverPixNotice(notice: PixWebhookRequest) {
  return inject(testApp.app, {
    method: "POST",
    url: "/webhooks/pix",
    headers: { ...notice.headers, "content-type": "application/json" },
    payload: notice.rawBody,
  });
}

async function payByPixWebhook(loadId: string) {
  const charge = await issuedCharge(loadId);
  const notice = fakePix().pay(charge.providerChargeId);
  if (!notice) throw new Error("fake Pix provider lost the charge");
  const res = await deliverPixNotice(notice);
  expect(res.statusCode).toBe(204);
  return charge;
}

async function loadOf(token: string, loadId: string): Promise<Load> {
  const res = await call(token, "GET", `/loads/${loadId}`);
  expect(res.statusCode).toBe(200);
  return res.json<Load>();
}

async function readCode(token: string, loadId: string): Promise<string> {
  const load = await loadOf(token, loadId);
  expect(load.status).toBe("paid");
  if (!load.code) throw new Error("paid load has no code");
  return load.code;
}

async function linkDriver(token: string, code: string): Promise<DriverActiveLoad> {
  const preview = await call(token, "POST", "/driver/load/preview", { code });
  expect(preview.statusCode).toBe(200);
  expect(preview.json<DriverLoadPreview>()).toMatchObject({
    rewardCents: RULES.DRIVER_REWARD_CENTS,
  });
  const linked = await call(token, "POST", "/driver/load", { code });
  expect(linked.statusCode).toBe(200);
  const body = linked.json<DriverActiveLoad>();
  if (!body.load) throw new Error("linking answered no load");
  return body;
}

async function startTracking(token: string, loadId: string): Promise<void> {
  const res = await call(token, "POST", `/driver/loads/${loadId}/tracking`, {
    consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
  });
  expect(res.statusCode).toBe(200);
}

async function sendDropoffPoint(token: string, loadId: string): Promise<void> {
  const res = await call(token, "POST", `/driver/loads/${loadId}/points`, {
    points: [{ recordedAt: new Date().toISOString(), lat: DROPOFF.lat, lng: DROPOFF.lng }],
  });
  expect(res.statusCode).toBe(200);
  expect(res.json<SendPointsResponse>().accepted).toBe(1);
}

function deliverReceipt(token: string, loadId: string, extra: object = {}) {
  return call(token, "POST", `/driver/loads/${loadId}/receipt`, {
    takenAt: new Date().toISOString(),
    lat: DROPOFF.lat,
    lng: DROPOFF.lng,
    photoBase64: JPEG,
    ...extra,
  });
}

async function walletOf(token: string): Promise<Wallet> {
  const res = await call(token, "GET", "/driver/wallet");
  expect(res.statusCode).toBe(200);
  return res.json<Wallet>();
}

async function verifyEmail(user: { token: string; email: string }): Promise<void> {
  const request = await call(user.token, "POST", "/auth/email-verification/request");
  expect(request.statusCode).toBe(202);
  const message = mailsTo(testApp.app, user.email).at(-1);
  if (!message) throw new Error("no verification email was sent");
  const confirm = await call(null, "POST", "/auth/email-verification/confirm", {
    token: tokenFromMail(message, VERIFY_EMAIL_PATH),
  });
  expect(confirm.statusCode).toBe(204);
}

async function setPixKey(token: string, cpf: string): Promise<Wallet> {
  const res = await call(token, "POST", "/driver/wallet/pix-key", {
    password: PASSWORD,
    cpf,
    pixKeyType: "email",
    pixKey: "motorista@example.com",
  });
  expect(res.statusCode).toBe(200);
  return res.json<Wallet>();
}

/**
 * Test database only: moves the 7-day reward hold and the 24 h key-change waiting period into the
 * past, as `wallet.int-spec.ts` does. The hold itself is enforced by `available_at` (trigger 0027).
 */
async function advanceRewardHold(driverId: string): Promise<void> {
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

/** Test database only: moves the start of tracking back `hours` without the immutability triggers. */
async function backdateTrackingStart(loadId: string, hours: number): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      sql`update loads set tracking_started_at = now() - make_interval(hours => ${hours}) where id = ${loadId}`,
    );
  });
}

/** Test database only: moves a charge's deadline back past its grace period. */
async function moveChargeDeadline(chargeId: string, minutesAgo: number): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx
      .update(pixCharges)
      .set({
        createdAt: sql`now() - make_interval(mins => ${minutesAgo + 60})`,
        expiresAt: sql`now() - make_interval(mins => ${minutesAgo})`,
      })
      .where(eq(pixCharges.id, chargeId));
  });
}

/** Test database only: the 30-day code deadline moves into the past. */
async function expireLoadCode(loadId: string): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      sql`update load_codes set expires_at = now() - interval '1 minute' where load_id = ${loadId}`,
    );
  });
}

interface LoadMoney {
  outcome: string | null;
  driverCents: number;
  driverIds: string[];
  shipperCents: number;
  creditUsedCents: number;
  platformCents: number;
  totalCents: number;
}

/** What one load generated: driver wallet entries, shipper credit and the platform share. */
async function moneyOf(loadId: string): Promise<LoadMoney> {
  const [load] = await testApp.db.select().from(loads).where(eq(loads.id, loadId));
  if (!load) throw new Error(`load ${loadId} not found`);
  const wallet = await testApp.db
    .select({
      driverId: driverWalletEntries.driverId,
      amountCents: driverWalletEntries.amountCents,
    })
    .from(driverWalletEntries)
    .where(eq(driverWalletEntries.loadId, loadId));
  const credits = await testApp.db
    .select({ kind: shipperCreditEntries.kind, amountCents: shipperCreditEntries.amountCents })
    .from(shipperCreditEntries)
    .where(eq(shipperCreditEntries.loadId, loadId));
  const driverCents = wallet.reduce((sum, entry) => sum + entry.amountCents, 0);
  const driverIds = [
    ...new Set(wallet.filter((entry) => entry.amountCents > 0).map((entry) => entry.driverId)),
  ];
  const shipperCents = credits
    .filter((entry) => entry.kind === "cancelled" || entry.kind === "code_expired")
    .reduce((sum, entry) => sum + entry.amountCents, 0);
  let platformCents = 0;
  if (load.status === "closed") {
    if (load.outcome === "completed") platformCents = load.platformShareCents;
    else if (load.outcome === "unproven_delivery") platformCents = load.priceCents;
  }
  return {
    outcome: load.outcome,
    driverCents,
    driverIds,
    shipperCents,
    creditUsedCents: load.creditAppliedCents,
    platformCents,
    totalCents: driverCents + shipperCents + platformCents,
  };
}

async function expectSection8(
  loadId: string,
  expected: {
    outcome: string | null;
    driverCents: number;
    shipperCents: number;
    platformCents: number;
  },
): Promise<LoadMoney> {
  const money = await moneyOf(loadId);
  expect(money).toMatchObject(expected);
  // Sections 2 and 8: never both, and never more or less than the R$ 15 of the load.
  expect(money.driverCents > 0 && money.shipperCents > 0).toBe(false);
  expect(money.totalCents).toBe(money.driverCents + money.shipperCents + money.platformCents);
  expect(money.totalCents).toBe(money.outcome === null ? 0 : RULES.LOAD_PRICE_CENTS);
  return money;
}

async function snapshotOf(loadId: string) {
  const [row] = await testApp.db.select().from(loads).where(eq(loads.id, loadId));
  const money = await moneyOf(loadId);
  const receipts = await testApp.db
    .select({
      loadId: deliveryReceipts.loadId,
      takenAt: deliveryReceipts.takenAt,
      storageKey: deliveryReceipts.storageKey,
    })
    .from(deliveryReceipts)
    .where(eq(deliveryReceipts.loadId, loadId));
  const codes = await testApp.db
    .select({
      code: loadCodes.code,
      status: loadCodes.status,
      expiresAt: loadCodes.expiresAt,
      usedAt: loadCodes.usedAt,
      usedBy: loadCodes.usedBy,
      revokedAt: loadCodes.revokedAt,
      revokedBy: loadCodes.revokedBy,
    })
    .from(loadCodes)
    .where(eq(loadCodes.loadId, loadId))
    .orderBy(asc(loadCodes.createdAt), asc(loadCodes.id));
  const charges = await testApp.db
    .select({
      id: pixCharges.id,
      status: pixCharges.status,
      totalCents: pixCharges.totalCents,
      paidAt: pixCharges.paidAt,
    })
    .from(pixCharges)
    .where(eq(pixCharges.loadId, loadId));
  const payments = await testApp.db
    .select({
      chargeId: pixPayments.chargeId,
      endToEndId: pixPayments.endToEndId,
      amountCents: pixPayments.amountCents,
      disposition: pixPayments.disposition,
      paidAt: pixPayments.paidAt,
    })
    .from(pixPayments)
    .innerJoin(pixCharges, eq(pixCharges.id, pixPayments.chargeId))
    .where(eq(pixCharges.loadId, loadId))
    .orderBy(asc(pixPayments.createdAt), asc(pixPayments.id));
  return { row, money, receipts, codes, charges, payments };
}

describe("AC-26.1 — completed by receipt", () => {
  it("AC-26.1 closes by receipt, releases R$ 7 after 7 days and leaves R$ 8 to the platform", async () => {
    const shipper = await signupUser("shipper");
    const driver = await signupUser("driver");
    const created = await createLoad(shipper.token);
    await payByPixWebhook(created.id);
    const code = await readCode(shipper.token, created.id);
    await linkDriver(driver.token, code);
    await startTracking(driver.token, created.id);
    await sendDropoffPoint(driver.token, created.id);

    const receipt = await deliverReceipt(driver.token, created.id);
    expect(receipt.statusCode).toBe(200);
    expect(receipt.json<DriverActiveLoad>().lastResult).toMatchObject({
      loadId: created.id,
      outcome: "completed",
      closedBy: "receipt",
      rewardCents: RULES.DRIVER_REWARD_CENTS,
    });
    expect(await loadOf(shipper.token, created.id)).toMatchObject({
      status: "closed",
      outcome: "completed",
      closedBy: "receipt",
    });
    await expectSection8(created.id, {
      outcome: "completed",
      driverCents: RULES.DRIVER_REWARD_CENTS,
      shipperCents: 0,
      platformCents: RULES.PLATFORM_SHARE_CENTS,
    });
    expect(await walletOf(driver.token)).toMatchObject({
      availableCents: 0,
      pendingCents: RULES.DRIVER_REWARD_CENTS,
      expectedCents: 0,
    });

    await verifyEmail(driver);
    const withKey = await setPixKey(driver.token, syntheticCpf());
    expect(withKey.blockedUntil).not.toBeNull();
    await advanceRewardHold(driver.id);

    const ready = await walletOf(driver.token);
    expect(ready).toMatchObject({
      availableCents: RULES.DRIVER_REWARD_CENTS,
      pendingCents: 0,
      emailVerified: true,
    });
    expect(ready.blockedUntil).toBeNull();
    const withdrawn = await call(driver.token, "POST", "/driver/wallet/withdrawals", {
      requestId: randomUUID(),
      amountCents: RULES.MIN_WITHDRAWAL_CENTS,
      feeCents: ready.feeCents,
    });
    expect(withdrawn.statusCode).toBe(200);
    expect(withdrawn.json<Wallet>()).toMatchObject({ availableCents: 0, pendingCents: 0 });
    expect(
      await testApp.db.select().from(withdrawals).where(eq(withdrawals.driverId, driver.id)),
    ).toMatchObject([{ status: "paid", amountCents: 700, feeCents: 100 }]);

    const credits = await call(shipper.token, "GET", "/credits");
    expect(credits.statusCode).toBe(200);
    expect(credits.json<{ balanceCents: number }>().balanceCents).toBe(0);
    const money = await expectSection8(created.id, {
      outcome: "completed",
      driverCents: RULES.DRIVER_REWARD_CENTS,
      shipperCents: 0,
      platformCents: RULES.PLATFORM_SHARE_CENTS,
    });
    expect(money.driverIds).toEqual([driver.id]);

    const before = await snapshotOf(created.id);
    const closedAgain = await call(shipper.token, "POST", `/loads/${created.id}/close`);
    expect(closedAgain.statusCode).toBe(200);
    expect(await snapshotOf(created.id)).toEqual(before);
    expectApiError(
      await call(shipper.token, "POST", `/loads/${created.id}/cancel`),
      409,
      "load_not_cancellable",
    );
    expect(await snapshotOf(created.id)).toEqual(before);
  });
});

describe("AC-26.2 — completed by the shipper, paid with credit", () => {
  it("AC-26.2 shipper closes a load paid with credit from a cancelled load and the credit does not come back", async () => {
    const shipper = await signupUser("shipper");
    const driver = await signupUser("driver");
    const cancelled = await createLoad(shipper.token);
    await payByPixWebhook(cancelled.id);
    const cancelledRes = await call(shipper.token, "POST", `/loads/${cancelled.id}/cancel`);
    expect(cancelledRes.statusCode).toBe(200);
    await expectSection8(cancelled.id, {
      outcome: "cancelled",
      driverCents: 0,
      shipperCents: RULES.LOAD_PRICE_CENTS,
      platformCents: 0,
    });

    const quoteRes = await call(shipper.token, "GET", "/loads/quote");
    expect(quoteRes.statusCode).toBe(200);
    expect(quoteRes.json<LoadQuote>()).toMatchObject({
      creditBalanceCents: RULES.LOAD_PRICE_CENTS,
      creditAppliedCents: RULES.LOAD_PRICE_CENTS,
      pixBaseCents: 0,
      pixTotalCents: 0,
    });
    const created = await createLoad(shipper.token);
    expect(created).toMatchObject({
      status: "paid",
      creditAppliedCents: RULES.LOAD_PRICE_CENTS,
      pix: null,
    });
    if (!created.code) throw new Error("credit-paid load has no code");
    await linkDriver(driver.token, created.code);
    await startTracking(driver.token, created.id);
    const closed = await call(shipper.token, "POST", `/loads/${created.id}/close`);
    expect(closed.statusCode).toBe(200);
    expect(closed.json<Load>()).toMatchObject({
      status: "closed",
      outcome: "completed",
      closedBy: "shipper",
    });

    const money = await expectSection8(created.id, {
      outcome: "completed",
      driverCents: RULES.DRIVER_REWARD_CENTS,
      shipperCents: 0,
      platformCents: RULES.PLATFORM_SHARE_CENTS,
    });
    expect(money.creditUsedCents).toBe(RULES.LOAD_PRICE_CENTS);
    expect(money.driverIds).toEqual([driver.id]);
    expect(await walletOf(driver.token)).toMatchObject({
      availableCents: 0,
      pendingCents: RULES.DRIVER_REWARD_CENTS,
      expectedCents: 0,
    });

    const entries = await testApp.db
      .select({ kind: shipperCreditEntries.kind, amountCents: shipperCreditEntries.amountCents })
      .from(shipperCreditEntries)
      .where(eq(shipperCreditEntries.loadId, created.id));
    expect(entries).toEqual([{ kind: "applied_to_load", amountCents: -RULES.LOAD_PRICE_CENTS }]);
    const credits = await call(shipper.token, "GET", "/credits");
    expect(credits.statusCode).toBe(200);
    expect(credits.json<{ balanceCents: number }>().balanceCents).toBe(0);

    const before = await snapshotOf(created.id);
    const closedAgain = await call(shipper.token, "POST", `/loads/${created.id}/close`);
    expect(closedAgain.statusCode).toBe(200);
    expect(await snapshotOf(created.id)).toEqual(before);
    expectApiError(
      await call(shipper.token, "POST", `/loads/${created.id}/cancel`),
      409,
      "load_not_cancellable",
    );
    expect(await snapshotOf(created.id)).toEqual(before);
  });
});

describe("AC-26.3 — shipper cancels", () => {
  it("AC-26.3 cancels with and without a linked driver, gives credit and frees the driver", async () => {
    const shipperEmpty = await signupUser("shipper");
    const shipperLinked = await signupUser("shipper");
    const driver = await signupUser("driver");

    const withoutDriver = await createLoad(shipperEmpty.token);
    await payByPixWebhook(withoutDriver.id);
    expect(await loadOf(shipperEmpty.token, withoutDriver.id)).toMatchObject({ status: "paid" });
    const cancelledEmpty = await call(
      shipperEmpty.token,
      "POST",
      `/loads/${withoutDriver.id}/cancel`,
    );
    expect(cancelledEmpty.statusCode).toBe(200);
    expect(cancelledEmpty.json<Load>()).toMatchObject({ status: "closed", outcome: "cancelled" });
    await expectSection8(withoutDriver.id, {
      outcome: "cancelled",
      driverCents: 0,
      shipperCents: RULES.LOAD_PRICE_CENTS,
      platformCents: 0,
    });
    const beforeEmpty = await snapshotOf(withoutDriver.id);
    expect(
      (await call(shipperEmpty.token, "POST", `/loads/${withoutDriver.id}/cancel`)).statusCode,
    ).toBe(200);
    expect(await snapshotOf(withoutDriver.id)).toEqual(beforeEmpty);

    const linkedLoad = await createLoad(shipperLinked.token);
    await payByPixWebhook(linkedLoad.id);
    const code = await readCode(shipperLinked.token, linkedLoad.id);
    await linkDriver(driver.token, code);
    const active = await call(driver.token, "GET", "/driver/load");
    expect(active.statusCode).toBe(200);
    expect(active.json<DriverActiveLoad>().load?.id).toBe(linkedLoad.id);

    const cancelledLinked = await call(
      shipperLinked.token,
      "POST",
      `/loads/${linkedLoad.id}/cancel`,
    );
    expect(cancelledLinked.statusCode).toBe(200);
    expect(cancelledLinked.json<Load>()).toMatchObject({ status: "closed", outcome: "cancelled" });
    await expectSection8(linkedLoad.id, {
      outcome: "cancelled",
      driverCents: 0,
      shipperCents: RULES.LOAD_PRICE_CENTS,
      platformCents: 0,
    });

    const afterCancel = await call(driver.token, "GET", "/driver/load");
    expect(afterCancel.statusCode).toBe(200);
    const driverState = afterCancel.json<DriverActiveLoad>();
    expect(driverState.load).toBeNull();
    expect(driverState.lastResult).toMatchObject({
      loadId: linkedLoad.id,
      outcome: "cancelled",
      rewardCents: 0,
    });
    expectApiError(
      await call(driver.token, "POST", `/driver/loads/${linkedLoad.id}/tracking`, {
        consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
      }),
      404,
      "not_found",
    );
    for (const token of [shipperEmpty.token, shipperLinked.token]) {
      const credits = await call(token, "GET", "/credits");
      expect(credits.statusCode).toBe(200);
      const creditBody = credits.json<{ balanceCents: number; entries: { kind: string }[] }>();
      expect(creditBody.balanceCents).toBe(RULES.LOAD_PRICE_CENTS);
      expect(creditBody.entries.map((entry) => entry.kind)).toEqual(["cancelled"]);
    }

    const before = await snapshotOf(linkedLoad.id);
    expect(
      (await call(shipperLinked.token, "POST", `/loads/${linkedLoad.id}/cancel`)).statusCode,
    ).toBe(200);
    expect(await snapshotOf(linkedLoad.id)).toEqual(before);
    expectApiError(
      await call(driver.token, "POST", "/driver/load/preview", { code }),
      404,
      "invalid_code",
    );
    await testApp.app.get(LoadPaymentsService).expireUnusedCodes();
    expect(await snapshotOf(linkedLoad.id)).toEqual(before);
  });
});

describe("AC-26.4 — code expired unused", () => {
  it("AC-26.4 expires the code after 30 days and credits R$ 15 only once", async () => {
    const shipper = await signupUser("shipper");
    const driver = await signupUser("driver");
    const created = await createLoad(shipper.token);
    await payByPixWebhook(created.id);
    const code = await readCode(shipper.token, created.id);
    expect(await loadOf(shipper.token, created.id)).toMatchObject({ status: "paid", code });

    await expireLoadCode(created.id);
    const payments = testApp.app.get(LoadPaymentsService);
    await payments.expireUnusedCodes();

    expect(await loadOf(shipper.token, created.id)).toMatchObject({
      status: "closed",
      outcome: "code_expired",
    });
    await expectSection8(created.id, {
      outcome: "code_expired",
      driverCents: 0,
      shipperCents: RULES.LOAD_PRICE_CENTS,
      platformCents: 0,
    });
    const entries = await testApp.db
      .select({
        kind: shipperCreditEntries.kind,
        amountCents: shipperCreditEntries.amountCents,
      })
      .from(shipperCreditEntries)
      .where(eq(shipperCreditEntries.loadId, created.id));
    expect(entries).toEqual([{ kind: "code_expired", amountCents: RULES.LOAD_PRICE_CENTS }]);
    const credits = await call(shipper.token, "GET", "/credits");
    expect(credits.statusCode).toBe(200);
    expect(credits.json<{ balanceCents: number }>().balanceCents).toBe(RULES.LOAD_PRICE_CENTS);

    const before = await snapshotOf(created.id);
    await payments.expireUnusedCodes();
    expect(await snapshotOf(created.id)).toEqual(before);
    expectApiError(
      await call(driver.token, "POST", "/driver/load/preview", { code }),
      404,
      "invalid_code",
    );
    expect(await snapshotOf(created.id)).toEqual(before);
  });
});

describe("AC-26.5 — driver released, another completes", () => {
  it("AC-26.5 releases the first driver and only the second gets the reward", async () => {
    const shipper = await signupUser("shipper");
    const first = await signupUser("driver");
    const second = await signupUser("driver");
    const created = await createLoad(shipper.token);
    await payByPixWebhook(created.id);
    const oldCode = await readCode(shipper.token, created.id);
    await linkDriver(first.token, oldCode);

    const releasedRes = await call(shipper.token, "POST", `/loads/${created.id}/release-driver`);
    expect(releasedRes.statusCode).toBe(200);
    const released = releasedRes.json<Load>();
    expect(released).toMatchObject({ status: "paid" });
    expect(released.code).toBeTruthy();
    expect(released.code).not.toBe(oldCode);
    const newCode = released.code ?? "";
    expect(await loadOf(shipper.token, created.id)).toMatchObject({
      status: "paid",
      code: newCode,
    });
    const firstState = await call(first.token, "GET", "/driver/load");
    expect(firstState.statusCode).toBe(200);
    expect(firstState.json<DriverActiveLoad>()).toMatchObject({
      load: null,
      lastResult: { loadId: created.id, outcome: "released", rewardCents: 0 },
    });

    await linkDriver(second.token, newCode);
    await startTracking(second.token, created.id);
    await sendDropoffPoint(second.token, created.id);
    const receipt = await deliverReceipt(second.token, created.id);
    expect(receipt.statusCode).toBe(200);
    expect(receipt.json<DriverActiveLoad>().lastResult).toMatchObject({
      loadId: created.id,
      outcome: "completed",
      closedBy: "receipt",
      rewardCents: RULES.DRIVER_REWARD_CENTS,
    });

    const money = await expectSection8(created.id, {
      outcome: "completed",
      driverCents: RULES.DRIVER_REWARD_CENTS,
      shipperCents: 0,
      platformCents: RULES.PLATFORM_SHARE_CENTS,
    });
    expect(money.driverIds).toEqual([second.id]);
    expect(
      await testApp.db
        .select({
          driverId: driverWalletEntries.driverId,
          kind: driverWalletEntries.kind,
          amountCents: driverWalletEntries.amountCents,
        })
        .from(driverWalletEntries)
        .where(eq(driverWalletEntries.loadId, created.id)),
    ).toEqual([
      {
        driverId: second.id,
        kind: "reward",
        amountCents: RULES.DRIVER_REWARD_CENTS,
      },
    ]);
    expect(await walletOf(first.token)).toMatchObject({
      availableCents: 0,
      pendingCents: 0,
      history: [],
    });
    expect(await walletOf(second.token)).toMatchObject({
      availableCents: 0,
      pendingCents: RULES.DRIVER_REWARD_CENTS,
    });

    const before = await snapshotOf(created.id);
    expectApiError(
      await call(first.token, "POST", "/driver/load/preview", { code: oldCode }),
      404,
      "invalid_code",
    );
    expectApiError(
      await call(shipper.token, "POST", `/loads/${created.id}/release-driver`),
      409,
      "swap_not_allowed",
    );
    expect((await call(shipper.token, "POST", `/loads/${created.id}/close`)).statusCode).toBe(200);
    expect(await snapshotOf(created.id)).toEqual(before);
  });
});

describe("AC-26.6 — unproven delivery", () => {
  it("AC-26.6 closes without receipt or confirmation as unproven and ignores a late receipt", async () => {
    const shipper = await signupUser("shipper");
    const driver = await signupUser("driver");
    const created = await createLoad(shipper.token);
    await payByPixWebhook(created.id);
    const code = await readCode(shipper.token, created.id);
    await linkDriver(driver.token, code);
    await startTracking(driver.token, created.id);

    await backdateTrackingStart(
      created.id,
      RULES.TRACKING_MAX_HOURS + RULES.UNPROVEN_SYNC_HOURS + 1,
    );
    await testApp.app.get(LoadClosingService).closeUnproven();

    const load = await loadOf(shipper.token, created.id);
    expect(load).toMatchObject({ status: "closed", outcome: "unproven_delivery" });
    expect(load.closedBy).toBeUndefined();
    await expectSection8(created.id, {
      outcome: "unproven_delivery",
      driverCents: 0,
      shipperCents: 0,
      platformCents: RULES.LOAD_PRICE_CENTS,
    });

    const before = await snapshotOf(created.id);
    const lateReceipt = await deliverReceipt(driver.token, created.id);
    expect(lateReceipt.statusCode).toBe(200);
    expect(lateReceipt.json<DriverActiveLoad>().lastResult).toMatchObject({
      loadId: created.id,
      outcome: "unproven_delivery",
      rewardCents: 0,
    });
    expect(await snapshotOf(created.id)).toEqual(before);
    expectApiError(
      await call(shipper.token, "GET", `/loads/${created.id}/receipt`),
      404,
      "not_found",
    );
    expectApiError(
      await call(shipper.token, "POST", `/loads/${created.id}/close`),
      409,
      "load_not_closable",
    );
    await testApp.app.get(LoadClosingService).closeUnproven();
    expect(await snapshotOf(created.id)).toEqual(before);
  });
});

describe("AC-26.7 — driver interrupts", () => {
  it("AC-26.7 interrupts the trip, leaves R$ 15 to the platform and frees the driver", async () => {
    const shipper = await signupUser("shipper");
    const driver = await signupUser("driver");
    const created = await createLoad(shipper.token);
    await payByPixWebhook(created.id);
    const code = await readCode(shipper.token, created.id);
    await linkDriver(driver.token, code);
    await startTracking(driver.token, created.id);
    await sendDropoffPoint(driver.token, created.id);

    const interrupted = await call(driver.token, "POST", `/driver/loads/${created.id}/interrupt`);
    expect(interrupted.statusCode).toBe(200);
    const body = interrupted.json<DriverActiveLoad>();
    expect(body.load).toBeNull();
    expect(body.lastResult).toMatchObject({
      loadId: created.id,
      outcome: "interrupted",
      rewardCents: 0,
    });
    expect(await loadOf(shipper.token, created.id)).toMatchObject({
      status: "closed",
      outcome: "unproven_delivery",
    });
    await expectSection8(created.id, {
      outcome: "unproven_delivery",
      driverCents: 0,
      shipperCents: 0,
      platformCents: RULES.LOAD_PRICE_CENTS,
    });

    const before = await snapshotOf(created.id);
    const again = await call(driver.token, "POST", `/driver/loads/${created.id}/interrupt`);
    expect(again.statusCode).toBe(200);
    expect(again.json<DriverActiveLoad>()).toEqual(body);
    expect(await snapshotOf(created.id)).toEqual(before);
    expectApiError(
      await call(shipper.token, "POST", `/loads/${created.id}/close`),
      409,
      "load_not_closable",
    );
    expect(await snapshotOf(created.id)).toEqual(before);

    const free = await call(driver.token, "GET", "/driver/load");
    expect(free.statusCode).toBe(200);
    expect(free.json<DriverActiveLoad>()).toMatchObject({
      load: null,
      lastResult: { loadId: created.id, outcome: "interrupted", rewardCents: 0 },
    });

    const next = await createLoad(shipper.token);
    await payByPixWebhook(next.id);
    const nextCode = await readCode(shipper.token, next.id);
    const nextLinked = await linkDriver(driver.token, nextCode);
    expect(nextLinked.load?.id).toBe(next.id);
    expect(
      (await call(driver.token, "GET", "/driver/load")).json<DriverActiveLoad>().load?.id,
    ).toBe(next.id);
    expect(await snapshotOf(created.id)).toEqual(before);
  });
});

describe("AC-26.8 — expired and late Pix", () => {
  it("AC-26.8 creates no money for an expired or late Pix and marks the late one as late", async () => {
    const shipper = await signupUser("shipper");
    const expiredLoad = await createLoad(shipper.token);
    const expiredCharge = await issuedCharge(expiredLoad.id);
    const lateLoad = await createLoad(shipper.token);
    const lateCharge = await issuedCharge(lateLoad.id);

    await moveChargeDeadline(expiredCharge.id, 30);
    await moveChargeDeadline(lateCharge.id, 30);
    const payments = testApp.app.get(LoadPaymentsService);
    await payments.expireUnpaid();

    for (const id of [expiredLoad.id, lateLoad.id]) {
      expect(await loadOf(shipper.token, id)).toMatchObject({ status: "payment_expired" });
      await expectSection8(id, {
        outcome: null,
        driverCents: 0,
        shipperCents: 0,
        platformCents: 0,
      });
    }
    const expiredBefore = await snapshotOf(expiredLoad.id);
    const lateBefore = await snapshotOf(lateLoad.id);
    expect(expiredBefore.charges).toMatchObject([{ id: expiredCharge.id, status: "expired" }]);
    expect(lateBefore.charges).toMatchObject([{ id: lateCharge.id, status: "expired" }]);
    expect(expiredBefore.payments).toEqual([]);
    expect(lateBefore.payments).toEqual([]);

    const lateNotice = fakePix().pay(lateCharge.providerChargeId);
    if (!lateNotice) throw new Error("fake Pix provider lost the charge");
    expect((await deliverPixNotice(lateNotice)).statusCode).toBe(204);

    expect(await loadOf(shipper.token, lateLoad.id)).toMatchObject({ status: "payment_expired" });
    await expectSection8(lateLoad.id, {
      outcome: null,
      driverCents: 0,
      shipperCents: 0,
      platformCents: 0,
    });
    const lateAfter = await snapshotOf(lateLoad.id);
    expect(lateAfter.payments).toMatchObject([
      {
        chargeId: lateCharge.id,
        disposition: "late",
        amountCents: lateCharge.totalCents,
      },
    ]);
    expect(lateAfter.charges).toMatchObject([{ id: lateCharge.id, status: "expired" }]);

    const credits = await call(shipper.token, "GET", "/credits");
    expect(credits.statusCode).toBe(200);
    expect(credits.json<{ balanceCents: number }>().balanceCents).toBe(0);

    const lateMoneyBefore = await snapshotOf(lateLoad.id);
    await payments.expireUnpaid();
    expect(await snapshotOf(expiredLoad.id)).toEqual(expiredBefore);
    expect(await snapshotOf(lateLoad.id)).toEqual(lateMoneyBefore);
    expect((await deliverPixNotice(lateNotice)).statusCode).toBe(204);
    expect(await snapshotOf(lateLoad.id)).toEqual(lateMoneyBefore);
    expect(await snapshotOf(expiredLoad.id)).toEqual(expiredBefore);
  });
});
