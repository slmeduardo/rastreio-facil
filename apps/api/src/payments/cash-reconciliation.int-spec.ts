import { randomInt, randomUUID } from "node:crypto";
import { isValidCpf, type LoadQuote, RULES } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cashReconciliations, reserveFundEntries, users, withdrawals } from "../db/schema.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
  insertLoad,
  mailsTo,
} from "../test/auth-fixtures.js";
import { insertCreditEntry } from "../test/load-fixtures.js";
import { createTestApp, getFakePixProvider, type TestApp } from "../test/test-app.js";
import { brlCents, cashReconciliationSubject } from "./cash-reconciliation.mail.js";
import { CashReconciliationService } from "./cash-reconciliation.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

/** `SUPPORT_EMAIL` of vitest.integration.config.ts. */
const SUPPORT_EMAIL = "suporte@example.com";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const constraint = (name: string) => ({ cause: { constraint_name: name } });

function call(token: string, method: "GET" | "POST", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

function syntheticCpf(): string {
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

/** A verified driver with the Pix key set and a R$ 7 reward ready to withdraw. */
async function readyDriver() {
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
  const key = await call(driver.token, "POST", "/driver/wallet/pix-key", {
    password: FIXTURE_PASSWORD,
    cpf: syntheticCpf(),
    pixKeyType: "email",
    pixKey: "motorista@example.com",
  });
  expect(key.statusCode).toBe(200);
  await passPeriods(driver.user.id);
  return { id: driver.user.id, token: driver.token };
}

function receiptBody() {
  return {
    takenAt: new Date().toISOString(),
    lat: -22.9,
    lng: -43.2,
    photoBase64: JPEG,
  };
}

const reserveOf = (loadId: string) =>
  testApp.db.select().from(reserveFundEntries).where(eq(reserveFundEntries.loadId, loadId));

/** A load in `tracking` with its driver, ready to be completed by receipt or by the shipper. */
async function trackedLoad() {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const loadId = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "tracking",
  });
  return { shipper, driver, loadId };
}

describe("reserve fund (AC-09.1)", () => {
  it("AC-09.1 adds R$ 0,80 once when completed by receipt and by shipper close", async () => {
    const byReceipt = await trackedLoad();
    const receipt = await call(
      byReceipt.driver.token,
      "POST",
      `/driver/loads/${byReceipt.loadId}/receipt`,
      receiptBody(),
    );
    expect(receipt.statusCode).toBe(200);
    expect(await reserveOf(byReceipt.loadId)).toMatchObject([
      { amountCents: RULES.RESERVE_FUND_CENTS_PER_LOAD },
    ]);
    // Repeating the receipt does not add another entry.
    expect(
      (
        await call(
          byReceipt.driver.token,
          "POST",
          `/driver/loads/${byReceipt.loadId}/receipt`,
          receiptBody(),
        )
      ).statusCode,
    ).toBe(200);
    expect(await reserveOf(byReceipt.loadId)).toHaveLength(1);

    const byShipper = await trackedLoad();
    const closed = await call(byShipper.shipper.token, "POST", `/loads/${byShipper.loadId}/close`);
    expect(closed.statusCode).toBe(200);
    expect(await reserveOf(byShipper.loadId)).toMatchObject([
      { amountCents: RULES.RESERVE_FUND_CENTS_PER_LOAD },
    ]);
    // Closing again changes nothing.
    expect(
      (await call(byShipper.shipper.token, "POST", `/loads/${byShipper.loadId}/close`)).statusCode,
    ).toBe(200);
    expect(await reserveOf(byShipper.loadId)).toHaveLength(1);
  });

  it("AC-09.1 refuses to change or delete an entry and rejects a load that is not completed", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const completedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    expect(await reserveOf(completedId)).toHaveLength(1);

    await expect(
      testApp.db
        .update(reserveFundEntries)
        .set({ amountCents: 160 })
        .where(eq(reserveFundEntries.loadId, completedId)),
    ).rejects.toMatchObject(constraint("reserve_fund_entries_append_only"));
    await expect(
      testApp.db.delete(reserveFundEntries).where(eq(reserveFundEntries.loadId, completedId)),
    ).rejects.toMatchObject(constraint("reserve_fund_entries_append_only"));
    await expect(
      testApp.db
        .insert(reserveFundEntries)
        .values({ loadId: completedId, amountCents: RULES.RESERVE_FUND_CENTS_PER_LOAD }),
    ).rejects.toMatchObject(constraint("reserve_fund_entries_load_unique"));

    const notCompleted = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    await expect(
      testApp.db
        .insert(reserveFundEntries)
        .values({ loadId: notCompleted, amountCents: RULES.RESERVE_FUND_CENTS_PER_LOAD }),
    ).rejects.toMatchObject(constraint("reserve_fund_entries_guard"));
  });
});

describe("daily cash reconciliation (AC-09.2)", () => {
  it("AC-09.2 records every liability part and is ok with loads, credits and wallets in several states", async () => {
    const service = testApp.app.get(CashReconciliationService);
    const before = await service.run();
    expect(before.ok).toBe(true);

    // Shipper credit from a cancelled paid load.
    const shipper = await newUser("shipper");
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

    // Loads still active: paid, linked and tracking each owe the driver R$ 7 when completed.
    await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
    const linkedDriver = await newUser("driver");
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: linkedDriver.user.id,
      status: "linked",
    });
    const trackingDriver = await newUser("driver");
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: trackingDriver.user.id,
      status: "tracking",
    });

    // Driver with one pending reward (safety period), driver with two available rewards and one
    // paid withdrawal, and driver with one reward in a processing withdrawal.
    const pendingDriver = await newUser("driver");
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: pendingDriver.user.id,
      status: "closed",
    });
    const withdrawnDriver = await newUser("driver");
    for (let count = 0; count < 2; count++) {
      await insertLoad(testApp.db, {
        shipperId: shipper.user.id,
        driverId: withdrawnDriver.user.id,
        status: "closed",
      });
    }
    await passPeriods(withdrawnDriver.user.id);
    const [paidWithdrawal] = await testApp.db
      .insert(withdrawals)
      .values({
        driverId: withdrawnDriver.user.id,
        requestId: randomUUID(),
        provider: "fake",
        amountCents: RULES.DRIVER_REWARD_CENTS,
        feeCents: 100,
      })
      .returning({ id: withdrawals.id });
    expect(paidWithdrawal).toBeDefined();
    await testApp.db
      .update(withdrawals)
      .set({ status: "paid", settledAt: sql`now()` })
      .where(eq(withdrawals.id, paidWithdrawal?.id ?? ""));

    const inFlightDriver = await newUser("driver");
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: inFlightDriver.user.id,
      status: "closed",
    });
    await passPeriods(inFlightDriver.user.id);
    await testApp.db.insert(withdrawals).values({
      driverId: inFlightDriver.user.id,
      requestId: randomUUID(),
      provider: "fake",
      amountCents: RULES.DRIVER_REWARD_CENTS,
      feeCents: 100,
    });

    const row = await service.run();
    expect(row.ok).toBe(true);
    expect(row.creditMismatches).toBe(0);
    expect(row.shortfallCents).toBe(0);
    expect(row.providerBalanceCents).toBe(before.providerBalanceCents + 8 * 1500 - 700);
    expect(row.shipperCreditsCents).toBe(before.shipperCreditsCents + 1500);
    expect(row.activeRewardsCents).toBe(before.activeRewardsCents + 3 * 700);
    expect(row.driverBalancesCents).toBe(before.driverBalancesCents + 700 + 700);
    expect(row.withdrawalsInFlightCents).toBe(before.withdrawalsInFlightCents + 700);
    expect(row.reserveFundCents).toBe(before.reserveFundCents + 4 * 80);

    // Append-only: the snapshot cannot be rewritten or deleted.
    const mine = eq(cashReconciliations.id, row.id);
    await expect(
      testApp.db.update(cashReconciliations).set({ ok: false }).where(mine),
    ).rejects.toMatchObject(constraint("cash_reconciliations_append_only"));
    await expect(testApp.db.delete(cashReconciliations).where(mine)).rejects.toMatchObject(
      constraint("cash_reconciliations_append_only"),
    );
  });

  it("keeps the owed total unchanged for a load awaiting payment that used credit", async () => {
    const service = testApp.app.get(CashReconciliationService);
    const fake = getFakePixProvider(testApp.app);
    fake.setBalanceOffsetCents(0);
    const shipper = await newUser("shipper");
    const cancelledId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "closed",
    });
    // A cancelled load of R$ 5,00 gives a R$ 5,00 credit (the normal price is R$ 15,00).
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update loads set price_cents = 500, driver_reward_cents = 0, platform_share_cents = 500 where id = ${cancelledId}`,
      );
    });
    await insertCreditEntry(testApp.db, {
      shipperId: shipper.user.id,
      loadId: cancelledId,
      kind: "cancelled",
      amountCents: 500,
    });

    const before = await service.run();
    expect(before.ok).toBe(true);
    const quoteRes = await call(shipper.token, "GET", "/loads/quote");
    expect(quoteRes.statusCode).toBe(200);
    const quote = quoteRes.json<LoadQuote>();
    expect(quote.creditAppliedCents).toBe(500);
    const create = await call(shipper.token, "POST", "/loads", {
      requestId: randomUUID(),
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
      expectedPixTotalCents: quote.pixTotalCents,
    });
    expect(create.statusCode).toBe(201);
    expect(create.json<{ status: string; creditAppliedCents: number }>()).toMatchObject({
      status: "awaiting_payment",
      creditAppliedCents: 500,
    });

    const after = await service.run();
    expect(after.ok).toBe(true);
    expect(after.pendingCreditCents).toBe(before.pendingCreditCents + 500);
    expect(after.shipperCreditsCents).toBe(before.shipperCreditsCents - 500);
    const owed = (row: typeof before) =>
      row.shipperCreditsCents +
      row.activeRewardsCents +
      row.pendingCreditCents +
      row.driverBalancesCents +
      row.withdrawalsInFlightCents +
      row.reserveFundCents;
    expect(owed(after)).toBe(owed(before));
  });

  it("retries the snapshot when the provider balance changes between the two reads", async () => {
    const service = testApp.app.get(CashReconciliationService);
    const fake = getFakePixProvider(testApp.app);
    fake.setBalanceOffsetCents(0);
    const base = await fake.balanceCents();
    const readsBefore = fake.balanceReadCount;
    fake.queueBalanceOffsetsCents([-100_000_000, 0, 0, 0]);

    const row = await service.run();

    expect(fake.balanceReadCount - readsBefore).toBe(4);
    expect(row.ok).toBe(true);
    expect(row.providerBalanceCents).toBe(base);
    expect(row.shortfallCents).toBe(0);
  });

  it("records the latest values after 3 unstable attempts without an unconfirmed shortfall", async () => {
    const service = testApp.app.get(CashReconciliationService);
    const fake = getFakePixProvider(testApp.app);
    fake.setBalanceOffsetCents(0);
    const base = await fake.balanceCents();
    const readsBefore = fake.balanceReadCount;
    fake.queueBalanceOffsetsCents([-100_000_000, 0, -100_000_000, 0, -100_000_000, 0]);

    const row = await service.run();

    expect(fake.balanceReadCount - readsBefore).toBe(6);
    expect(row.ok).toBe(true);
    expect(row.providerBalanceCents).toBe(base);
    expect(row.shortfallCents).toBe(0);
  });

  it("records a shortfall after 3 unstable attempts when both reads confirm it", async () => {
    const service = testApp.app.get(CashReconciliationService);
    const fake = getFakePixProvider(testApp.app);
    fake.setBalanceOffsetCents(0);
    fake.queueBalanceOffsetsCents([
      -100_000_000, -100_000_001, -100_000_000, -100_000_001, -100_000_000, -100_000_001,
    ]);

    try {
      const row = await service.run();
      expect(row.ok).toBe(false);
      expect(row.shortfallCents).toBeGreaterThan(0);
    } finally {
      const recovered = await service.run();
      expect(recovered.ok).toBe(true);
    }
  });

  it("does not crash at boot or record a row when the provider throws", async () => {
    const service = testApp.app.get(CashReconciliationService);
    const fake = getFakePixProvider(testApp.app);
    const before = await testApp.db
      .select({ id: cashReconciliations.id })
      .from(cashReconciliations);
    const pausedBefore = await service.withdrawalsPaused();
    fake.failNextBalance();

    await expect(service.onApplicationBootstrap()).resolves.toBeUndefined();

    const after = await testApp.db.select({ id: cashReconciliations.id }).from(cashReconciliations);
    expect(after).toHaveLength(before.length);
    expect(await service.withdrawalsPaused()).toBe(pausedBefore);
    await service.beforeApplicationShutdown();
  });
});

describe("cash shortfall pauses withdrawals (AC-09.3)", () => {
  it("AC-09.3 records the shortfall, alerts support, pauses withdrawals and resumes after an ok run", async () => {
    const service = testApp.app.get(CashReconciliationService);
    const fake = getFakePixProvider(testApp.app);
    const { id: driverId, token } = await readyDriver();
    const requestId = randomUUID();
    const withdrawal = { requestId, amountCents: 700, feeCents: 100 };
    const withdraw = () => call(token, "POST", "/driver/wallet/withdrawals", withdrawal);
    const mine = eq(withdrawals.driverId, driverId);

    try {
      fake.setBalanceOffsetCents(-100_000_000);
      const mailsBefore = mailsTo(testApp.app, SUPPORT_EMAIL).length;

      const failed = await service.run();
      expect(failed.ok).toBe(false);
      expect(failed.shortfallCents).toBeGreaterThan(0);
      expect(failed.creditMismatches).toBe(0);

      const mails = mailsTo(testApp.app, SUPPORT_EMAIL);
      expect(mails).toHaveLength(mailsBefore + 1);
      const notice = mails.at(-1);
      expect(notice?.subject).toBe(cashReconciliationSubject(failed.shortfallCents));
      expect(notice?.subject).toContain("Conferência de caixa: falta de R$ ");
      expect(notice?.text).toContain(brlCents(failed.shortfallCents));

      expectApiError(await withdraw(), 503, "withdrawals_paused");
      expect(await testApp.db.select().from(withdrawals).where(mine)).toEqual([]);

      fake.setBalanceOffsetCents(0);
      const recovered = await service.run();
      expect(recovered.ok).toBe(true);
      expect(recovered.shortfallCents).toBe(0);
      expect(mailsTo(testApp.app, SUPPORT_EMAIL)).toHaveLength(mailsBefore + 1);

      expect((await withdraw()).statusCode).toBe(200);
      expect(await testApp.db.select().from(withdrawals).where(mine)).toMatchObject([
        { amountCents: 700, status: "paid" },
      ]);
    } finally {
      fake.setBalanceOffsetCents(0);
    }
  });
});
