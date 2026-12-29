import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { Load, LoadQuote } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  loadCodes,
  loads,
  pixChargeReversals,
  pixCharges,
  pixPayments,
  pixWebhookEvents,
  shipperCreditEntries,
} from "../db/schema.js";
import { PixChargesService } from "../payments/pix-charges.service.js";
import type { PixProvider, PixWebhookRequest } from "../payments/pix-provider.js";
import { PixRecordsService } from "../payments/pix-records.service.js";
import { pixTxid } from "../payments/pix-txid.js";
import { PIX_WEBHOOK_BODY_LIMIT } from "../payments/pix-webhook-body.js";
import { createUserWithSession, expectApiError } from "../test/auth-fixtures.js";
import { createTestApp, getFakePixProvider, type TestApp } from "../test/test-app.js";
import { DevPixModule } from "./dev-pix.module.js";
import { LoadPaymentsService } from "./load-payments.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const newShipper = () => createUserWithSession(testApp.app, { role: "shipper" });
const fake = () => getFakePixProvider(testApp.app);

async function createLoad(token: string): Promise<Load> {
  const headers = { authorization: `Bearer ${token}` };
  const quote = await testApp.app.inject({ url: "/loads/quote", headers });
  const res = await testApp.app.inject({
    method: "POST",
    url: "/loads",
    headers,
    payload: {
      requestId: randomUUID(),
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
      expectedPixTotalCents: quote.json<LoadQuote>().pixTotalCents,
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json<Load>();
}

async function chargeOf(loadId: string) {
  const [charge] = await testApp.db.select().from(pixCharges).where(eq(pixCharges.loadId, loadId));
  if (!charge?.providerChargeId) throw new Error("no issued charge");
  return { ...charge, providerChargeId: charge.providerChargeId };
}

async function newCharge() {
  const { token } = await newShipper();
  const load = await createLoad(token);
  return { token, load, charge: await chargeOf(load.id) };
}

function deliver({ rawBody, headers }: PixWebhookRequest) {
  return testApp.app.inject({
    method: "POST",
    url: "/webhooks/pix",
    headers: { ...headers, "content-type": "application/json" },
    payload: rawBody,
  });
}

function paymentNotice(providerChargeId: string): PixWebhookRequest {
  const notice = fake().pay(providerChargeId);
  if (!notice) throw new Error("unknown charge");
  return notice;
}

const simulate = (token: string, loadId: string) =>
  testApp.app.inject({
    method: "POST",
    url: `/dev/pix/loads/${loadId}/pay`,
    headers: { authorization: `Bearer ${token}` },
  });

async function statusOf(loadId: string) {
  const [row] = await testApp.db
    .select({ load: loads.status, charge: pixCharges.status })
    .from(loads)
    .innerJoin(pixCharges, eq(pixCharges.loadId, loads.id))
    .where(eq(loads.id, loadId));
  return row;
}

async function dispositionsOf(chargeId: string) {
  const rows = await testApp.db
    .select({ disposition: pixPayments.disposition })
    .from(pixPayments)
    .where(eq(pixPayments.chargeId, chargeId));
  return rows.map((row) => row.disposition).sort();
}

/** Ends the charge and the load as the expiry sweep does (the deadline cannot be changed). */
async function expire(loadId: string): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.update(pixCharges).set({ status: "expired" }).where(eq(pixCharges.loadId, loadId));
    await tx.update(loads).set({ status: "payment_expired" }).where(eq(loads.id, loadId));
  });
}

/** Test database only: moves a charge's deadline back without the immutability triggers. */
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

const runExpiry = () => testApp.app.get(LoadPaymentsService).expireUnpaid();

describe("POST /webhooks/pix", () => {
  it("pays the load once, however many times it is delivered", async () => {
    const { load, charge } = await newCharge();
    const notice = paymentNotice(charge.providerChargeId);

    const [first, second] = await Promise.all([deliver(notice), deliver(notice)]);
    expect([first.statusCode, second.statusCode]).toEqual([204, 204]);
    // A new event about the same payment changes nothing either.
    expect((await deliver(fake().notice(charge.providerChargeId))).statusCode).toBe(204);

    expect(await statusOf(load.id)).toEqual({ load: "paid", charge: "paid" });
    expect(await dispositionsOf(charge.id)).toEqual(["applied"]);
  });

  it("refuses a bad signature and changes nothing", async () => {
    const { load, charge } = await newCharge();
    const notice = paymentNotice(charge.providerChargeId);
    const body = notice.rawBody.toString();
    const old = Math.floor(Date.now() / 1000) - 600;

    for (const bad of [
      { rawBody: notice.rawBody, headers: {} },
      // The same JSON in other bytes.
      { rawBody: Buffer.from(`${body} `), headers: notice.headers },
      fake().signed(body, old),
    ]) {
      expectApiError(await deliver(bad), 401, "unauthorized");
    }
    expect(await statusOf(load.id)).toEqual({ load: "awaiting_payment", charge: "pending" });
  });

  it("believes the provider, not the notice, and keeps a later redelivery", async () => {
    const { load, charge } = await newCharge();
    const notice = fake().signed(
      JSON.stringify({
        eventId: randomUUID(),
        providerChargeId: charge.providerChargeId,
        status: "paid",
        payer: { name: "Fulano", cpf: "00000000000" },
      }),
    );

    expect((await deliver(notice)).statusCode).toBe(204);
    expect(await statusOf(load.id)).toEqual({ load: "awaiting_payment", charge: "pending" });

    fake().pay(charge.providerChargeId);
    expect((await deliver(notice)).statusCode).toBe(204);
    expect(await statusOf(load.id)).toEqual({ load: "paid", charge: "paid" });
  });

  it("answers 204 to unknown charges and odd signed bodies", async () => {
    for (const notice of [
      fake().notice("fake-unknown"),
      fake().signed("{}"),
      fake().signed("[1]"),
    ]) {
      expect((await deliver(notice)).statusCode).toBe(204);
    }
  });

  it("limits the body of this route only", async () => {
    const big = JSON.stringify({ pad: "x".repeat(PIX_WEBHOOK_BODY_LIMIT) });
    expectApiError(await deliver(fake().signed(big)), 413, "payload_too_large");

    const elsewhere = await testApp.app.inject({
      method: "POST",
      url: "/auth/login",
      headers: { "content-type": "application/json" },
      remoteAddress: "10.22.0.1",
      payload: big,
    });
    expect(elsewhere.statusCode).not.toBe(413);
  });

  it("answers 5xx and keeps nothing when the provider cannot be read", async () => {
    const { load, charge } = await newCharge();
    const notice = paymentNotice(charge.providerChargeId);
    const spy = vi.spyOn(fake(), "getCharge").mockRejectedValueOnce(new Error("down"));
    expect((await deliver(notice)).statusCode).toBe(500);
    spy.mockRestore();

    expect((await deliver(notice)).statusCode).toBe(204);
    expect(await statusOf(load.id)).toEqual({ load: "paid", charge: "paid" });
  });

  it("does not pay a load with another amount", async () => {
    const { load, charge } = await newCharge();
    const notice = paymentNotice(charge.providerChargeId);
    const state = await fake().getCharge(charge.providerChargeId);
    if (!state) throw new Error("unknown charge");
    const spy = vi
      .spyOn(fake(), "getCharge")
      .mockResolvedValueOnce({ ...state, totalCents: state.totalCents - 1 });

    expect((await deliver(notice)).statusCode).toBe(204);
    spy.mockRestore();
    expect(await statusOf(load.id)).toEqual({ load: "awaiting_payment", charge: "pending" });
    expect(await dispositionsOf(charge.id)).toEqual(["amount_mismatch"]);
  });

  it("records a reversal once, keeping the charge paid", async () => {
    const { load, charge } = await newCharge();
    await deliver(paymentNotice(charge.providerChargeId));
    const notice = fake().reverse(charge.providerChargeId, { amountCents: 100, reason: "med" });
    if (!notice) throw new Error("unknown charge");
    const warn = vi.spyOn(Logger.prototype, "warn");

    await deliver(notice);
    await deliver(fake().notice(charge.providerChargeId));

    const rows = await testApp.db
      .select()
      .from(pixChargeReversals)
      .where(eq(pixChargeReversals.chargeId, charge.id));
    expect(rows).toMatchObject([{ amountCents: 100, reason: "med", origin: "webhook" }]);
    // A MED on a paid load with no driver closes it as cancelled; the charge stays paid (part 27).
    expect(await statusOf(load.id)).toEqual({ load: "closed", charge: "paid" });
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("reversal_med"));
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`Pix returned before link, cancelled: load=${load.id}`),
    );
    warn.mockRestore();

    for (const table of [pixPayments, pixChargeReversals]) {
      const mine = eq(table.chargeId, charge.id);
      await expect(testApp.db.update(table).set({ amountCents: 1 }).where(mine)).rejects.toThrow();
      await expect(testApp.db.delete(table).where(mine)).rejects.toThrow();
    }
  });

  it("purges old events only", async () => {
    const [old, recent] = [randomUUID(), randomUUID()];
    await testApp.db.insert(pixWebhookEvents).values([
      { provider: "fake", eventId: old, receivedAt: sql`now() - interval '31 days'` },
      { provider: "fake", eventId: recent },
    ]);
    await testApp.app.get(PixRecordsService).purgeEvents();
    const left = await testApp.db.select().from(pixWebhookEvents);
    expect(left.map((row) => row.eventId)).toContain(recent);
    expect(left.map((row) => row.eventId)).not.toContain(old);
  });

  it("revokes the active code when the webhook records a reversal (AC-20.4)", async () => {
    const { load, charge } = await newCharge();
    expect((await deliver(paymentNotice(charge.providerChargeId))).statusCode).toBe(204);
    const before = await testApp.db
      .select({ status: loadCodes.status })
      .from(loadCodes)
      .where(eq(loadCodes.loadId, load.id));
    expect(before).toEqual([{ status: "active" }]);
    const notice = fake().reverse(charge.providerChargeId, { amountCents: 100, reason: "med" });
    if (!notice) throw new Error("unknown charge");
    const warn = vi.spyOn(Logger.prototype, "warn");

    try {
      expect((await deliver(notice)).statusCode).toBe(204);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(`Pix for support: txid=${pixTxid(charge.id)} reversal_med`),
      );
    } finally {
      warn.mockRestore();
    }

    const after = await testApp.db
      .select({ status: loadCodes.status })
      .from(loadCodes)
      .where(eq(loadCodes.loadId, load.id));
    expect(after).toEqual([{ status: "revoked" }]);
  });
});

async function codeStatusesOf(loadId: string) {
  const rows = await testApp.db
    .select({ status: loadCodes.status })
    .from(loadCodes)
    .where(eq(loadCodes.loadId, loadId));
  return rows.map((row) => row.status);
}

describe("returned Pix and the load code", () => {
  it("keeps the code when support gives back a duplicate payment (AC-20.4)", async () => {
    const { load, charge } = await newCharge();
    fake().pay(charge.providerChargeId);
    expect((await deliver(paymentNotice(charge.providerChargeId))).statusCode).toBe(204);
    expect(await dispositionsOf(charge.id)).toEqual(["applied", "duplicate"]);
    const notice = fake().reverse(charge.providerChargeId, {
      amountCents: charge.totalCents,
      reason: "refund",
    });
    if (!notice) throw new Error("unknown charge");

    expect((await deliver(notice)).statusCode).toBe(204);

    expect(await codeStatusesOf(load.id)).toEqual(["active"]);
    expect(await statusOf(load.id)).toEqual({ load: "paid", charge: "paid" });
  });

  it("revokes the code when a refund goes beyond the duplicate payments (AC-20.4)", async () => {
    const { load, charge } = await newCharge();
    expect((await deliver(paymentNotice(charge.providerChargeId))).statusCode).toBe(204);
    const notice = fake().reverse(charge.providerChargeId, { amountCents: 1, reason: "refund" });
    if (!notice) throw new Error("unknown charge");

    expect((await deliver(notice)).statusCode).toBe(204);

    expect(await codeStatusesOf(load.id)).toEqual(["revoked"]);
  });
});

describe("Pix expiry asks the provider first", () => {
  it("applies a Pix paid within the deadline when the notice never arrived (AC-20.1)", async () => {
    const { load, charge } = await newCharge();
    // Paid 20 minutes ago, before the deadline moved to 10 minutes ago; no notice delivered.
    fake().pay(charge.providerChargeId, new Date(Date.now() - 20 * 60_000));
    await moveChargeDeadline(charge.id, 10);

    await runExpiry();

    expect(await statusOf(load.id)).toEqual({ load: "paid", charge: "paid" });
    expect(await dispositionsOf(charge.id)).toEqual(["applied"]);
    const codes = await testApp.db
      .select({ status: loadCodes.status })
      .from(loadCodes)
      .where(eq(loadCodes.loadId, load.id));
    expect(codes).toEqual([{ status: "active" }]);
    const credits = await testApp.db
      .select()
      .from(shipperCreditEntries)
      .where(eq(shipperCreditEntries.loadId, load.id));
    expect(credits).toHaveLength(0);
  });

  it("keeps a pending charge while the provider is down before 24 h, then expires it with support notice (AC-20.2)", async () => {
    const { load, charge } = await newCharge();
    // 23 h 55 min after the deadline: still inside the 24 h window, past the 5 min grace.
    await moveChargeDeadline(charge.id, 23 * 60 + 55);
    fake().failGetCharge(1_000);
    const warn = vi.spyOn(Logger.prototype, "warn");

    try {
      await runExpiry();
      expect(await statusOf(load.id)).toEqual({ load: "awaiting_payment", charge: "pending" });
      expect(warn).not.toHaveBeenCalledWith(
        expect.stringContaining("expired_without_provider_answer"),
      );

      // 24 h 5 min after the deadline: expiry gives up asking and warns support.
      await moveChargeDeadline(charge.id, 24 * 60 + 5);
      await runExpiry();
      expect(await statusOf(load.id)).toEqual({ load: "payment_expired", charge: "expired" });
      expect(warn).toHaveBeenCalledWith(
        `Pix for support: txid=${pixTxid(charge.id)} expired_without_provider_answer`,
      );
    } finally {
      warn.mockRestore();
      fake().failGetCharge(0);
    }
  });

  it("applies a Pix paid within the 5 min grace after the deadline (AC-20.1)", async () => {
    const { load, charge } = await newCharge();
    // Paid 8 minutes ago, 2 minutes after the deadline (10 minutes ago).
    fake().pay(charge.providerChargeId, new Date(Date.now() - 8 * 60_000));
    await moveChargeDeadline(charge.id, 10);

    await runExpiry();

    expect(await statusOf(load.id)).toEqual({ load: "paid", charge: "paid" });
    expect(await dispositionsOf(charge.id)).toEqual(["applied"]);
  });

  it("records a late payment notice on a pending charge as late, without paying the load (AC-20.1)", async () => {
    const { load, charge } = await newCharge();
    // The run that would expire it has not come yet; the Pix came well after the deadline.
    await moveChargeDeadline(charge.id, 30);

    expect((await deliver(paymentNotice(charge.providerChargeId))).statusCode).toBe(204);

    expect(await statusOf(load.id)).toEqual({ load: "payment_expired", charge: "expired" });
    expect(await dispositionsOf(charge.id)).toEqual(["late"]);
  });

  it("goes on with the other charges when one fails (AC-20.2)", async () => {
    const first = await newCharge();
    const second = await newCharge();
    await moveChargeDeadline(first.charge.id, 20);
    await moveChargeDeadline(second.charge.id, 10);
    const charges = testApp.app.get(PixChargesService);
    const original = charges.expire.bind(charges);
    const expire = vi
      .spyOn(charges, "expire")
      .mockImplementation((tx, chargeId) =>
        chargeId === first.charge.id ? Promise.reject(new Error("boom")) : original(tx, chargeId),
      );
    const error = vi.spyOn(Logger.prototype, "error");

    try {
      await runExpiry();
      expect(error).toHaveBeenCalledWith(
        expect.stringContaining(`Pix expiry failed: txid=${pixTxid(first.charge.id)}`),
      );
    } finally {
      expire.mockRestore();
      error.mockRestore();
    }

    expect(await statusOf(first.load.id)).toEqual({ load: "awaiting_payment", charge: "pending" });
    expect(await statusOf(second.load.id)).toEqual({ load: "payment_expired", charge: "expired" });
  });

  it("expires a Pix paid after the deadline and records it as late for support (AC-20.1)", async () => {
    const { load, charge } = await newCharge();
    // Paid 5 minutes ago, past the deadline (30 minutes ago) and its 5 min grace; no notice.
    fake().pay(charge.providerChargeId, new Date(Date.now() - 5 * 60_000));
    await moveChargeDeadline(charge.id, 30);
    const warn = vi.spyOn(Logger.prototype, "warn");

    try {
      await runExpiry();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(`Pix for support: txid=${pixTxid(charge.id)} late`),
      );
    } finally {
      warn.mockRestore();
    }

    expect(await statusOf(load.id)).toEqual({ load: "payment_expired", charge: "expired" });
    expect(await dispositionsOf(charge.id)).toEqual(["late"]);
  });
});

describe("POST /dev/pix/loads/:id/pay", () => {
  it("pays the own load, and a second payment goes to support", async () => {
    const { token, load, charge } = await newCharge();
    expect((await simulate(token, load.id)).statusCode).toBe(204);
    expect(await statusOf(load.id)).toEqual({ load: "paid", charge: "paid" });

    expect((await simulate(token, load.id)).statusCode).toBe(204);
    expect(await dispositionsOf(charge.id)).toEqual(["applied", "duplicate"]);
  });

  it("records a late payment with no change of money", async () => {
    const { token, load, charge } = await newCharge();
    await expire(load.id);

    expect((await simulate(token, load.id)).statusCode).toBe(204);
    expect(await statusOf(load.id)).toEqual({ load: "payment_expired", charge: "expired" });
    expect(await dispositionsOf(charge.id)).toEqual(["late"]);
  });

  it("is only for the shipper of the load", async () => {
    const { load } = await newCharge();
    const other = await newShipper();
    expectApiError(await simulate(other.token, load.id), 404, "not_found");
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    expectApiError(await simulate(driver.token, load.id), 403, "forbidden");
    expect(await statusOf(load.id)).toEqual({ load: "awaiting_payment", charge: "pending" });
  });

  it("refuses to exist with another provider", () => {
    expect(() => new DevPixModule({} as PixProvider)).toThrow("PIX_PROVIDER=fake");
  });
});
