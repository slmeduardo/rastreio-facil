import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import {
  CURRENT_TRACKING_CONSENT_VERSION,
  type Load,
  type LoadQuote,
  RULES,
} from "@rastreio/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  driverWalletEntries,
  fraudFlags,
  loadCodes,
  loads,
  notificationOutbox,
  pixChargeReversals,
  pixCharges,
  reserveFundEntries,
  rewardHolds,
  shipperCreditEntries,
  withdrawals,
} from "../db/schema.js";
import type { PixWebhookRequest } from "../payments/pix-provider.js";
import { createUserWithSession, inject } from "../test/auth-fixtures.js";
import { insertLoad } from "../test/load-fixtures.js";
import { createTestApp, getFakePixProvider, type TestApp } from "../test/test-app.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const constraint = (name: string) => ({ cause: { constraint_name: name } });
const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

const reserveOf = (loadId: string) =>
  testApp.db.select().from(reserveFundEntries).where(eq(reserveFundEntries.loadId, loadId));

async function reserveSum(): Promise<number> {
  const [row] = await testApp.db
    .select({ total: sql<string>`coalesce(sum(${reserveFundEntries.amountCents}), 0)::text` })
    .from(reserveFundEntries);
  return Number(row?.total ?? 0);
}

const holdsOf = (loadId: string) =>
  testApp.db.select().from(rewardHolds).where(eq(rewardHolds.loadId, loadId));

/** Test-only: seeds the reserve ledger to an exact total, with triggers off. */
async function seedReserveFundTo(totalCents: number, loadId: string): Promise<void> {
  const delta = totalCents - (await reserveSum());
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      sql`update reserve_fund_entries set amount_cents = amount_cents + ${delta} where load_id = ${loadId}`,
    );
  });
}

describe("reserve fund cap (AC-27.2)", () => {
  it("AC-27.2 writes 50 and then nothing when the cap is reached, and refuses a wrong amount", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const seedLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await seedReserveFundTo(RULES.RESERVE_FUND_CAP_CENTS - 50, seedLoadId);
    expect(await reserveSum()).toBe(199_950);

    let firstLoadId = "";
    let secondLoadId = "";
    try {
      firstLoadId = await insertLoad(testApp.db, {
        shipperId: shipper.user.id,
        driverId: driver.user.id,
        status: "closed",
      });
      expect(await reserveOf(firstLoadId)).toMatchObject([{ amountCents: 50 }]);
      expect(await reserveSum()).toBe(200_000);

      secondLoadId = await insertLoad(testApp.db, {
        shipperId: shipper.user.id,
        driverId: driver.user.id,
        status: "closed",
      });
      expect(await reserveOf(secondLoadId)).toEqual([]);
      expect(await reserveSum()).toBe(RULES.RESERVE_FUND_CAP_CENTS);

      // A direct write of the old fixed amount is refused: with the cap reached the expected amount
      // is 0.
      await expect(
        testApp.db
          .insert(reserveFundEntries)
          .values({ loadId: secondLoadId, amountCents: RULES.RESERVE_FUND_CENTS_PER_LOAD }),
      ).rejects.toMatchObject(constraint("reserve_fund_entries_guard"));
      expect(await reserveOf(secondLoadId)).toEqual([]);
    } finally {
      // Leave the cap free for the other files that share the test database.
      await testApp.db.transaction(async (tx) => {
        await tx.execute(sql`set local session_replication_role = replica`);
        for (const loadId of [seedLoadId, firstLoadId, secondLoadId]) {
          if (!loadId) continue;
          await tx.execute(sql`delete from reserve_fund_entries where load_id = ${loadId}`);
        }
      });
    }
  });
});

describe("reward holds (AC-27.3 and AC-27.4)", () => {
  it("AC-27.3 holds the reward on mocked_location, excludes it and releases it after 7 days", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const heldLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    const freeLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });

    // The alert arrives while the reward is still in its safety period, so the hold is created.
    await testApp.db.insert(fraudFlags).values({
      kind: "mocked_location",
      dedupeKey: `mocked_location:${heldLoadId}`,
      loadId: heldLoadId,
      userId: driver.user.id,
    });

    const holds = await holdsOf(heldLoadId);
    expect(holds).toHaveLength(1);
    expect(holds[0]).toMatchObject({ driverId: driver.user.id, reason: "mocked_location" });

    const outbox = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(
        and(eq(notificationOutbox.loadId, heldLoadId), eq(notificationOutbox.kind, "reward_held")),
      );
    expect(outbox).toMatchObject([
      {
        userId: driver.user.id,
        loadId: heldLoadId,
        dedupeKey: `reward_held:${heldLoadId}:mocked_location`,
      },
    ]);

    // A second hold for the same load and reason is a no-op.
    const duplicate = await testApp.db
      .insert(rewardHolds)
      .values({ loadId: heldLoadId, driverId: driver.user.id, reason: "mocked_location" })
      .onConflictDoNothing()
      .returning({ id: rewardHolds.id });
    expect(duplicate).toEqual([]);
    expect(await holdsOf(heldLoadId)).toHaveLength(1);

    // Time travel: both loads were completed 8 days ago and their base rewards are past the safety
    // period. The hold still extends the date of the held load.
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update loads set closed_at = now() - interval '8 days' where id in (${heldLoadId}, ${freeLoadId})`,
      );
      await tx.execute(
        sql`update driver_wallet_entries set available_at = now() - interval '1 day' where driver_id = ${driver.user.id}`,
      );
    });

    // The effective date is the later of the entry date and 7 days after the hold.
    const [dates] = await testApp.db
      .select({
        effective: sql<string>`wallet_entry_available_at(${heldLoadId}, now() - interval '1 day')::text`,
        heldUntil: sql<string>`(select max("created_at") + interval '168 hours' from "reward_holds" where "load_id" = ${heldLoadId})::text`,
      })
      .from(loads)
      .where(eq(loads.id, heldLoadId));
    expect(dates?.effective).toBe(dates?.heldUntil);

    // Only the load without a hold is available.
    const [available] = await testApp.db
      .select({ cents: sql<number>`driver_available_cents(${driver.user.id})::int` })
      .from(loads)
      .where(eq(loads.id, heldLoadId));
    expect(available?.cents).toBe(RULES.DRIVER_REWARD_CENTS);

    await expect(
      testApp.db.insert(withdrawals).values({
        driverId: driver.user.id,
        requestId: randomUUID(),
        provider: "fake",
        amountCents: RULES.DRIVER_REWARD_CENTS * 2,
        feeCents: RULES.WITHDRAWAL_FEE_CENTS,
      }),
    ).rejects.toMatchObject(constraint("driver_wallet_no_overdraw"));

    // Past the review period without a decision the same withdrawal goes through.
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update reward_holds set created_at = now() - interval '8 days' where load_id = ${heldLoadId}`,
      );
    });
    const [released] = await testApp.db
      .select({ cents: sql<number>`driver_available_cents(${driver.user.id})::int` })
      .from(loads)
      .where(eq(loads.id, heldLoadId));
    expect(released?.cents).toBe(RULES.DRIVER_REWARD_CENTS * 2);
    await testApp.db.insert(withdrawals).values({
      driverId: driver.user.id,
      requestId: randomUUID(),
      provider: "fake",
      amountCents: RULES.DRIVER_REWARD_CENTS * 2,
      feeCents: RULES.WITHDRAWAL_FEE_CENTS,
    });
  });

  it("does not hold a reward that is already available, leaving the driver's money usable", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const flaggedLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    const reversedLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update driver_wallet_entries set available_at = now() - interval '1 day' where driver_id = ${driver.user.id}`,
      );
    });
    const before = await testApp.db
      .select({ cents: sql<number>`driver_available_cents(${driver.user.id})::int` })
      .from(loads)
      .where(eq(loads.id, flaggedLoadId));

    await testApp.db.insert(fraudFlags).values({
      kind: "mocked_location",
      dedupeKey: `mocked_location:${flaggedLoadId}`,
      loadId: flaggedLoadId,
      userId: driver.user.id,
    });
    const [charge] = await testApp.db
      .select({ id: pixCharges.id })
      .from(pixCharges)
      .where(eq(pixCharges.loadId, reversedLoadId));
    if (!charge) throw new Error("load has no charge");
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: charge.id,
      endToEndId: randomUUID().replaceAll("-", ""),
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "med",
      origin: "webhook",
    });

    // Both late events are recorded for support, but neither creates a hold nor freezes the money.
    expect(await holdsOf(flaggedLoadId)).toEqual([]);
    expect(await holdsOf(reversedLoadId)).toEqual([]);
    expect(
      await testApp.db.select().from(fraudFlags).where(eq(fraudFlags.loadId, flaggedLoadId)),
    ).toHaveLength(1);
    expect(
      await testApp.db
        .select()
        .from(pixChargeReversals)
        .where(eq(pixChargeReversals.chargeId, charge.id)),
    ).toHaveLength(1);
    const after = await testApp.db
      .select({ cents: sql<number>`driver_available_cents(${driver.user.id})::int` })
      .from(loads)
      .where(eq(loads.id, flaggedLoadId));
    expect(before[0]?.cents).toBe(RULES.DRIVER_REWARD_CENTS * 2);
    expect(after[0]?.cents).toBe(RULES.DRIVER_REWARD_CENTS * 2);

    // The guard refuses a direct hold on an already available reward too.
    await expect(
      testApp.db
        .insert(rewardHolds)
        .values({ loadId: flaggedLoadId, driverId: driver.user.id, reason: "mocked_location" }),
    ).rejects.toMatchObject(constraint("reward_holds_guard"));
  });

  it("AC-27.4 holds the reward on a MED of a tracking load only", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const trackingLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "tracking",
    });
    const paidLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const chargeOf = async (loadId: string): Promise<string> => {
      const [charge] = await testApp.db
        .select({ id: pixCharges.id })
        .from(pixCharges)
        .where(eq(pixCharges.loadId, loadId));
      if (!charge) throw new Error("no charge");
      return charge.id;
    };
    const trackingChargeId = await chargeOf(trackingLoadId);
    const paidChargeId = await chargeOf(paidLoadId);
    const reverse = (chargeId: string, reason: "med" | "refund") =>
      testApp.db.insert(pixChargeReversals).values({
        chargeId,
        endToEndId: randomUUID().replaceAll("-", ""),
        amountCents: RULES.LOAD_PRICE_CENTS,
        reason,
        origin: "webhook",
      });

    // A non-MED refund does not hold the reward.
    await reverse(trackingChargeId, "refund");
    expect(await holdsOf(trackingLoadId)).toEqual([]);

    // A MED on a tracking load holds it once, even with a second MED.
    await reverse(trackingChargeId, "med");
    expect(await holdsOf(trackingLoadId)).toMatchObject([
      { driverId: driver.user.id, reason: "pix_returned" },
    ]);
    await reverse(trackingChargeId, "med");
    expect(await holdsOf(trackingLoadId)).toHaveLength(1);

    // A MED on a paid load without a driver holds nothing.
    await reverse(paidChargeId, "med");
    expect(await holdsOf(paidLoadId)).toEqual([]);
  });

  it("refuses UPDATE, DELETE and a hold for a load with another driver", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const otherDriver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    const [hold] = await testApp.db
      .insert(rewardHolds)
      .values({ loadId, driverId: driver.user.id, reason: "mocked_location" })
      .returning();
    if (!hold) throw new Error("insert returned no row");

    await expect(
      testApp.db
        .update(rewardHolds)
        .set({ createdAt: sql`now() - interval '1 day'` })
        .where(eq(rewardHolds.id, hold.id)),
    ).rejects.toMatchObject(constraint("reward_holds_append_only"));
    await expect(
      testApp.db.delete(rewardHolds).where(eq(rewardHolds.id, hold.id)),
    ).rejects.toMatchObject(constraint("reward_holds_append_only"));
    await expect(
      testApp.db
        .insert(rewardHolds)
        .values({ loadId, driverId: otherDriver.user.id, reason: "pix_returned" }),
    ).rejects.toMatchObject(constraint("reward_holds_guard"));
  });
});

describe("Pix returned by MED (AC-27.4, API)", () => {
  const call = (token: string, method: "GET" | "POST", url: string, payload?: object) =>
    inject(testApp.app, {
      method,
      url,
      headers: { authorization: `Bearer ${token}` },
      payload,
    });

  function deliverNotice(notice: PixWebhookRequest) {
    return inject(testApp.app, {
      method: "POST",
      url: "/webhooks/pix",
      headers: { ...notice.headers, "content-type": "application/json" },
      payload: notice.rawBody,
    });
  }

  async function paidLoadWithCharge() {
    const shipper = await newUser("shipper");
    const quoteRes = await call(shipper.token, "GET", "/loads/quote");
    expect(quoteRes.statusCode).toBe(200);
    const quote = quoteRes.json<LoadQuote>();
    const created = await call(shipper.token, "POST", "/loads", {
      requestId: randomUUID(),
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
      expectedPixTotalCents: quote.pixTotalCents,
    });
    expect(created.statusCode).toBe(201);
    const load = created.json<Load>();
    const [charge] = await testApp.db
      .select()
      .from(pixCharges)
      .where(eq(pixCharges.loadId, load.id));
    if (!charge?.providerChargeId) throw new Error("load has no issued charge");
    const fake = getFakePixProvider(testApp.app);
    const paidNotice = fake.pay(charge.providerChargeId);
    if (!paidNotice) throw new Error("fake provider lost the charge");
    expect((await deliverNotice(paidNotice)).statusCode).toBe(204);
    const paidRes = await call(shipper.token, "GET", `/loads/${load.id}`);
    expect(paidRes.statusCode).toBe(200);
    return { shipper, load: paidRes.json<Load>(), charge };
  }

  it("AC-27.4 closes a paid load without a driver, without credit, and revokes its code", async () => {
    const { shipper, load, charge } = await paidLoadWithCharge();
    const fake = getFakePixProvider(testApp.app);
    const warn = vi.spyOn(Logger.prototype, "warn");
    try {
      const notice = fake.reverse(charge.providerChargeId ?? "", {
        amountCents: RULES.LOAD_PRICE_CENTS,
        reason: "med",
      });
      if (!notice) throw new Error("unknown charge");
      expect((await deliverNotice(notice)).statusCode).toBe(204);
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(`Pix returned before link, cancelled: load=${load.id}`),
      );
    } finally {
      warn.mockRestore();
    }

    const [after] = await testApp.db.select().from(loads).where(eq(loads.id, load.id));
    expect(after).toMatchObject({
      status: "closed",
      outcome: "cancelled",
      driverId: null,
    });
    expect(after?.closedAt).toBeInstanceOf(Date);
    expect(
      await testApp.db
        .select({ status: loadCodes.status })
        .from(loadCodes)
        .where(eq(loadCodes.loadId, load.id)),
    ).toEqual([{ status: "revoked" }]);
    expect(
      await testApp.db
        .select()
        .from(shipperCreditEntries)
        .where(eq(shipperCreditEntries.loadId, load.id)),
    ).toEqual([]);
    expect(
      await testApp.db.select().from(rewardHolds).where(eq(rewardHolds.loadId, load.id)),
    ).toEqual([]);
    const pending = await testApp.db
      .select({ id: pixChargeReversals.id })
      .from(pixChargeReversals)
      .where(eq(pixChargeReversals.chargeId, charge.id));
    expect(pending).toHaveLength(1);
    expect((await call(shipper.token, "GET", `/loads/${load.id}`)).statusCode).toBe(200);
  });

  it("runs a MED webhook and a driver link on the same paid load without deadlock or 500", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { load, charge } = await paidLoadWithCharge();
      const driver = await newUser("driver");
      const fake = getFakePixProvider(testApp.app);
      const notice = fake.reverse(charge.providerChargeId ?? "", {
        amountCents: RULES.LOAD_PRICE_CENTS,
        reason: "med",
      });
      if (!notice) throw new Error("unknown charge");

      const [webhook, linked] = await Promise.all([
        deliverNotice(notice),
        call(driver.token, "POST", "/driver/load", { code: load.code }),
      ]);

      expect(webhook.statusCode).toBe(204);
      expect([200, 404]).toContain(linked.statusCode);
      const [after] = await testApp.db.select().from(loads).where(eq(loads.id, load.id));
      const holds = await holdsOf(load.id);
      if (linked.statusCode === 200) {
        expect(after).toMatchObject({
          status: "linked",
          outcome: null,
          driverId: driver.user.id,
        });
        expect(holds).toMatchObject([{ driverId: driver.user.id, reason: "pix_returned" }]);
      } else {
        expect(linked.json()).toMatchObject({ code: "invalid_code" });
        expect(after).toMatchObject({ status: "closed", outcome: "cancelled", driverId: null });
        expect(holds).toEqual([]);
        expect(
          await testApp.db
            .select()
            .from(shipperCreditEntries)
            .where(eq(shipperCreditEntries.loadId, load.id)),
        ).toEqual([]);
        expect(
          await testApp.db
            .select()
            .from(driverWalletEntries)
            .where(eq(driverWalletEntries.loadId, load.id)),
        ).toEqual([]);
      }
    }
  });

  it("AC-27.4 holds the reward of a tracking load and keeps the load running", async () => {
    const { load, charge } = await paidLoadWithCharge();
    const driver = await newUser("driver");
    expect((await call(driver.token, "POST", "/driver/load", { code: load.code })).statusCode).toBe(
      200,
    );
    expect(
      (
        await call(driver.token, "POST", `/driver/loads/${load.id}/tracking`, {
          consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
        })
      ).statusCode,
    ).toBe(200);

    const fake = getFakePixProvider(testApp.app);
    const notice = fake.reverse(charge.providerChargeId ?? "", {
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "med",
    });
    if (!notice) throw new Error("unknown charge");
    expect((await deliverNotice(notice)).statusCode).toBe(204);

    const [after] = await testApp.db.select().from(loads).where(eq(loads.id, load.id));
    expect(after).toMatchObject({ status: "tracking", driverId: driver.user.id, outcome: null });
    expect(
      await testApp.db
        .select()
        .from(rewardHolds)
        .where(and(eq(rewardHolds.loadId, load.id), eq(rewardHolds.driverId, driver.user.id))),
    ).toMatchObject([{ reason: "pix_returned" }]);
  });
});
