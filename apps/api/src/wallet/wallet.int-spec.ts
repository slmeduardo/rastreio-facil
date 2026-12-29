import { randomInt, randomUUID } from "node:crypto";
import { isValidCpf, RULES, type Wallet } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  driverPayoutProfiles,
  driverWalletEntries,
  fraudFlags,
  rewardHolds,
  users,
  withdrawals,
} from "../db/schema.js";
import { DriverWalletService } from "../payments/driver-wallet.service.js";
import { FakePayoutProvider } from "../payments/fake-payout-provider.js";
import { PayoutProvider } from "../payments/payout-provider.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { WalletService } from "./wallet.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

function call(token: string, method: "GET" | "POST", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

function syntheticCpf(): string {
  const base = String(randomInt(100_000_000, 999_999_999));
  for (let tail = 0; tail < 100; tail++) {
    const cpf = base + String(tail).padStart(2, "0");
    if (isValidCpf(cpf)) return cpf;
  }
  throw new Error("no check digits");
}

const provider = () => testApp.app.get<FakePayoutProvider>(PayoutProvider);
const wallet = async (token: string) => (await call(token, "GET", "/driver/wallet")).json<Wallet>();
const setKey = (token: string, body: object) =>
  call(token, "POST", "/driver/wallet/pix-key", {
    password: FIXTURE_PASSWORD,
    pixKeyType: "email",
    pixKey: "motorista@example.com",
    ...body,
  });
const withdrawal = (amountCents = 700, requestId: string = randomUUID()) => ({
  requestId,
  amountCents,
  feeCents: RULES.WITHDRAWAL_FEE_CENTS,
});
const closingWithdrawal = (amountCents: number, requestId: string = randomUUID()) => ({
  requestId,
  amountCents,
  feeCents: RULES.WITHDRAWAL_FEE_CENTS,
  purpose: "account_closing",
});
const withdraw = (token: string, body: object = withdrawal()) =>
  call(token, "POST", "/driver/wallet/withdrawals", body);

/**
 * Test-only time travel: as superuser with triggers off, moves the safety and waiting periods into
 * the past. No application path can do this.
 */
async function passPeriods(driverId: string) {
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

/** A verified driver with one completed load (R$ 7, still in the safety period). */
async function driverWithReward() {
  const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
  const driver = await createUserWithSession(testApp.app, { role: "driver" });
  await testApp.db
    .update(users)
    .set({ emailVerifiedAt: sql`now()` })
    .where(eq(users.id, driver.user.id));
  const completed = {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "closed",
  } as const;
  const loadId = await insertLoad(testApp.db, completed);
  return { ...driver, id: driver.user.id, loadId };
}

async function readyDriver() {
  const driver = await driverWithReward();
  expect((await setKey(driver.token, { cpf: syntheticCpf() })).statusCode).toBe(200);
  await passPeriods(driver.id);
  return driver;
}

/** A verified driver with a Pix key and exactly `cents` available (the rest of the R$ 7 paid out). */
async function driverWithAvailableCents(cents: number) {
  const driver = await readyDriver();
  const paidOut = RULES.DRIVER_REWARD_CENTS - cents;
  if (paidOut === 0) return driver;
  const [paid] = await testApp.db
    .insert(withdrawals)
    .values({
      driverId: driver.id,
      requestId: randomUUID(),
      provider: "fake",
      amountCents: paidOut,
      feeCents: RULES.WITHDRAWAL_FEE_CENTS,
    })
    .returning({ id: withdrawals.id });
  if (!paid) throw new Error("insert returned no row");
  await testApp.db
    .update(withdrawals)
    .set({ status: "paid", settledAt: sql`now()` })
    .where(eq(withdrawals.id, paid.id));
  return driver;
}

const constraint = (name: string) => ({ cause: { constraint_name: name } });

describe("pix key (step-up and personal data)", () => {
  it("asks the password, masks the data, keeps one CPF per account and starts a waiting period", async () => {
    const driver = await driverWithReward();
    const cpf = syntheticCpf();

    expectApiError(
      await setKey(driver.token, { cpf, password: "wrong password" }),
      403,
      "invalid_credentials",
    );
    expectApiError(await setKey(driver.token, { cpf: "11111111111" }), 400, "invalid_body");
    const saved = await setKey(driver.token, { cpf });
    expect(saved.statusCode).toBe(200);
    expect(saved.body).not.toContain(cpf);
    expect(saved.body).not.toContain("motorista@example.com");
    expect(saved.json<Wallet>().blockedUntil).not.toBeNull();
    expectApiError(await withdraw(driver.token), 409, "withdrawal_blocked");
    expectApiError(await setKey(driver.token, { cpf: syntheticCpf() }), 409, "cpf_locked");

    const other = await driverWithReward();
    expectApiError(await setKey(other.token, { cpf }), 409, "cpf_in_use");
    await expect(
      testApp.db
        .update(driverPayoutProfiles)
        .set({ cpf: syntheticCpf() })
        .where(eq(driverPayoutProfiles.driverId, driver.id)),
    ).rejects.toMatchObject(constraint("driver_payout_profiles_guard"));

    // A password change blocks again, even with an old key.
    await passPeriods(driver.id);
    await testApp.db
      .update(users)
      .set({ passwordChangedAt: sql`now()` })
      .where(eq(users.id, driver.id));
    expectApiError(await withdraw(driver.token), 409, "withdrawal_blocked");
  });
});

describe("withdrawals (money integrity)", () => {
  it("AC-27.1 quotes and pays no fee, so the driver gets the full amount", async () => {
    const driver = await readyDriver();
    expect((await wallet(driver.token)).feeCents).toBe(RULES.WITHDRAWAL_FEE_CENTS);
    const send = vi.spyOn(provider(), "send");
    try {
      const res = await withdraw(driver.token, withdrawal(RULES.DRIVER_REWARD_CENTS));

      expect(res.statusCode).toBe(200);
      expect(res.json<Wallet>().feeCents).toBe(RULES.WITHDRAWAL_FEE_CENTS);
      expect(send).toHaveBeenCalledWith(
        expect.objectContaining({ amountCents: RULES.DRIVER_REWARD_CENTS }),
      );
    } finally {
      send.mockRestore();
    }
    const rows = await testApp.db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.driverId, driver.id));
    expect(rows).toMatchObject([
      {
        status: "paid",
        amountCents: RULES.DRIVER_REWARD_CENTS,
        feeCents: RULES.WITHDRAWAL_FEE_CENTS,
      },
    ]);
  });

  it("holds the reward, pays once per requestId and refuses to overdraw", async () => {
    const driver = await driverWithReward();
    await setKey(driver.token, { cpf: syntheticCpf() });
    expect(await wallet(driver.token)).toMatchObject({ availableCents: 0, pendingCents: 700 });
    await passPeriods(driver.id);

    const body = withdrawal();
    const answers = await Promise.all([
      withdraw(driver.token, body),
      withdraw(driver.token, body),
      withdraw(driver.token, body),
    ]);
    expect(answers.map((res) => res.statusCode)).toEqual([200, 200, 200]);
    const rows = await testApp.db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.driverId, driver.id));
    expect(rows).toMatchObject([{ status: "paid", amountCents: 700, feeCents: 0 }]);
    expect(await wallet(driver.token)).toMatchObject({ availableCents: 0, pendingCents: 0 });
    expectApiError(await withdraw(driver.token), 409, "insufficient_balance");
  });

  it("AC-05.10 accepts a withdrawal of R$ 7, the minimum", async () => {
    const driver = await readyDriver();

    const res = await withdraw(driver.token, withdrawal(700));

    expect(res.statusCode).toBe(200);
    expect(await wallet(driver.token)).toMatchObject({ availableCents: 0, pendingCents: 0 });
    const rows = await testApp.db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.driverId, driver.id));
    expect(rows).toMatchObject([{ status: "paid", amountCents: 700, feeCents: 0 }]);
  });

  it("AC-05.10 refuses a withdrawal of 699 cents with 400", async () => {
    const driver = await readyDriver();

    const res = await withdraw(driver.token, withdrawal(699));

    expectApiError(res, 400, "invalid_body");
    expect(await wallet(driver.token)).toMatchObject({ availableCents: 700 });
    const rows = await testApp.db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.driverId, driver.id));
    expect(rows).toEqual([]);
  });

  it("AC-27.3 shows heldUntil and the effective date and refuses a withdrawal above available", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    await testApp.db
      .update(users)
      .set({ emailVerifiedAt: sql`now()` })
      .where(eq(users.id, driver.user.id));
    const heldLoadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    expect((await setKey(driver.token, { cpf: syntheticCpf() })).statusCode).toBe(200);
    // The alert arrives while the reward is still in its safety period, then time moves on.
    await testApp.db.insert(fraudFlags).values({
      kind: "mocked_location",
      dedupeKey: `mocked_location:${heldLoadId}`,
      loadId: heldLoadId,
      userId: driver.user.id,
    });
    const [hold] = await testApp.db
      .select()
      .from(rewardHolds)
      .where(eq(rewardHolds.loadId, heldLoadId));
    if (!hold) throw new Error("the flagged reward must be held");
    await passPeriods(driver.user.id);

    const current = await wallet(driver.token);
    expect(current).toMatchObject({
      availableCents: RULES.DRIVER_REWARD_CENTS,
      pendingCents: RULES.DRIVER_REWARD_CENTS,
    });
    const held = current.history.find((entry) => entry.heldUntil !== null);
    const free = current.history.find(
      (entry) => entry.kind === "reward" && entry.heldUntil === null,
    );
    const heldUntil = new Date(
      hold.createdAt.getTime() + RULES.REWARD_REVIEW_HOURS * 3_600_000,
    ).toISOString();
    expect(held).toMatchObject({ heldUntil, availableAt: heldUntil });
    expect(free?.heldUntil).toBeNull();
    expect(Date.parse(free?.availableAt ?? "")).toBeLessThan(Date.now());
    expect(
      current.history.every((entry) => entry.kind === "reward" || entry.heldUntil === null),
    ).toBe(true);

    expectApiError(
      await withdraw(driver.token, withdrawal(RULES.DRIVER_REWARD_CENTS * 2)),
      409,
      "insufficient_balance",
    );
    expect((await wallet(driver.token)).availableCents).toBe(RULES.DRIVER_REWARD_CENTS);
  });

  it("shows heldUntil only while the hold ends after both now and the reward's own date", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await testApp.db.insert(fraudFlags).values({
      kind: "mocked_location",
      dedupeKey: `mocked_location:${loadId}`,
      loadId,
      userId: driver.user.id,
    });
    // The hold ends before the reward's own release date: the reward is not held past its own date.
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update reward_holds set created_at = now() - interval '2 days' where load_id = ${loadId}`,
      );
      await tx.execute(
        sql`update driver_wallet_entries set available_at = now() + interval '10 days' where load_id = ${loadId}`,
      );
    });
    const [expected] = await testApp.db
      .select({
        availableAt: sql<string>`wallet_entry_available_at(${driverWalletEntries.loadId}, ${driverWalletEntries.availableAt})`,
      })
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.loadId, loadId));
    if (!expected) throw new Error("reward entry missing");

    const current = await wallet(driver.token);
    const entry = current.history.find((item) => item.kind === "reward");
    expect(entry).toMatchObject({
      heldUntil: null,
      availableAt: new Date(expected.availableAt).toISOString(),
    });
  });

  it("maps a database overdraw refusal to 409 when a hold arrives after the balance check", async () => {
    const driver = await readyDriver();
    const ledger = testApp.app.get(DriverWalletService);
    const originalAvailable = ledger.available.bind(ledger);
    let injected = false;
    const spy = vi.spyOn(ledger, "available").mockImplementation(async (executor, id) => {
      const cents = await originalAvailable(executor, id);
      if (!injected && id === driver.id) {
        injected = true;
        await testApp.db.transaction(async (tx) => {
          await tx.execute(sql`set local session_replication_role = replica`);
          await tx.insert(rewardHolds).values({
            loadId: driver.loadId,
            driverId: driver.id,
            reason: "mocked_location",
          });
        });
      }
      return cents;
    });
    try {
      expectApiError(
        await withdraw(driver.token, withdrawal(RULES.DRIVER_REWARD_CENTS)),
        409,
        "insufficient_balance",
      );
    } finally {
      spy.mockRestore();
    }
    expect(
      await testApp.db.select().from(withdrawals).where(eq(withdrawals.driverId, driver.id)),
    ).toEqual([]);
  });

  it("maps a database overdraw refusal to closing_amount_mismatch for account_closing", async () => {
    const driver = await driverWithAvailableCents(300);
    const ledger = testApp.app.get(DriverWalletService);
    const originalAvailable = ledger.available.bind(ledger);
    let injected = false;
    const spy = vi.spyOn(ledger, "available").mockImplementation(async (executor, id) => {
      const cents = await originalAvailable(executor, id);
      if (!injected && id === driver.id) {
        injected = true;
        await testApp.db.transaction(async (tx) => {
          await tx.execute(sql`set local session_replication_role = replica`);
          await tx.insert(rewardHolds).values({
            loadId: driver.loadId,
            driverId: driver.id,
            reason: "mocked_location",
          });
        });
      }
      return cents;
    });
    try {
      expectApiError(
        await withdraw(driver.token, closingWithdrawal(300)),
        409,
        "closing_amount_mismatch",
      );
    } finally {
      spy.mockRestore();
    }
    expect(
      await testApp.db.select().from(withdrawals).where(eq(withdrawals.driverId, driver.id)),
    ).toHaveLength(1);
  });

  it("lets only one of two concurrent withdrawals through", async () => {
    const driver = await readyDriver();
    const answers = await Promise.all([withdraw(driver.token), withdraw(driver.token)]);
    expect(answers.map((res) => res.statusCode).sort()).toEqual([200, 409]);
  });

  it("is enforced by the database itself", async () => {
    const driver = await readyDriver();
    const values = { driverId: driver.id, provider: "fake" as const, feeCents: 0 };
    const insert = (amountCents: number) =>
      testApp.db.insert(withdrawals).values({ ...values, requestId: randomUUID(), amountCents });

    await expect(insert(701)).rejects.toMatchObject(constraint("driver_wallet_no_overdraw"));
    await insert(700);
    await expect(insert(700)).rejects.toBeDefined();
    const entries = eq(driverWalletEntries.driverId, driver.id);
    await expect(
      testApp.db.update(driverWalletEntries).set({ amountCents: 9999 }).where(entries),
    ).rejects.toMatchObject(constraint("driver_wallet_entries_append_only"));
    await expect(testApp.db.delete(driverWalletEntries).where(entries)).rejects.toMatchObject(
      constraint("driver_wallet_entries_append_only"),
    );
    await expect(
      testApp.db
        .insert(driverWalletEntries)
        .values({ driverId: driver.id, kind: "reward", amountCents: 700, loadId: driver.loadId }),
    ).rejects.toMatchObject(constraint("driver_wallet_entries_load_paying_unique"));
    const settle = (status: "paid" | "failed") =>
      testApp.db
        .update(withdrawals)
        .set({ status, settledAt: sql`now()` })
        .where(eq(withdrawals.driverId, driver.id));
    await settle("paid");
    await expect(settle("failed")).rejects.toMatchObject(constraint("withdrawals_final"));
  });

  it("returns the whole amount when the payout fails, and nothing while it is unknown", async () => {
    const rejected = await readyDriver();
    provider().failNext("rejected");
    expect((await withdraw(rejected.token)).statusCode).toBe(200);
    expect(await wallet(rejected.token)).toMatchObject({ availableCents: 700 });

    const unknown = await readyDriver();
    provider().failNext("unavailable");
    const body = withdrawal();
    expect((await withdraw(unknown.token, body)).statusCode).toBe(200);
    expect(await wallet(unknown.token)).toMatchObject({ availableCents: 0 });
    expectApiError(await setKey(unknown.token, {}), 409, "withdrawal_pending");
    expectApiError(
      await call(unknown.token, "POST", "/auth/account/delete", {
        password: FIXTURE_PASSWORD,
        acknowledgeBalanceLoss: true,
      }),
      409,
      "withdrawal_pending",
    );
    // The same request sends it again.
    await withdraw(unknown.token, body);
    const rows = await testApp.db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.driverId, unknown.id));
    expect(rows).toMatchObject([{ status: "paid" }]);
    await testApp.app.get(WalletService).settlePending();
  });
});

describe("account closing withdrawal (AC-27.6)", () => {
  it("AC-27.6 accepts the whole R$ 3 below the minimum and refuses R$ 2", async () => {
    const driver = await driverWithAvailableCents(300);
    expect(await wallet(driver.token)).toMatchObject({
      availableCents: 300,
      pendingCents: 0,
    });

    expectApiError(
      await withdraw(driver.token, closingWithdrawal(200)),
      409,
      "closing_amount_mismatch",
    );
    expect((await wallet(driver.token)).availableCents).toBe(300);

    const accepted = await withdraw(driver.token, closingWithdrawal(300));
    expect(accepted.statusCode).toBe(200);
    expect(accepted.json<Wallet>()).toMatchObject({ availableCents: 0, pendingCents: 0 });
    const rows = await testApp.db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.driverId, driver.id));
    expect(rows).toContainEqual(
      expect.objectContaining({ status: "paid", amountCents: 300, feeCents: 0 }),
    );
  });

  it("AC-27.6 refuses a closing withdrawal while there is pending money", async () => {
    const driver = await readyDriver();
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.id,
      status: "closed",
    });
    expect(await wallet(driver.token)).toMatchObject({
      availableCents: RULES.DRIVER_REWARD_CENTS,
      pendingCents: RULES.DRIVER_REWARD_CENTS,
    });

    expectApiError(
      await withdraw(driver.token, closingWithdrawal(RULES.DRIVER_REWARD_CENTS)),
      409,
      "closing_amount_mismatch",
    );
    expectApiError(
      await withdraw(driver.token, closingWithdrawal(RULES.DRIVER_REWARD_CENTS * 2)),
      409,
      "closing_amount_mismatch",
    );
    expect((await wallet(driver.token)).availableCents).toBe(RULES.DRIVER_REWARD_CENTS);
  });
});

describe("account deletion with a wallet", () => {
  const remove = (token: string, acknowledgeBalanceLoss?: boolean) =>
    call(token, "POST", "/auth/account/delete", {
      password: FIXTURE_PASSWORD,
      acknowledgeBalanceLoss,
    });
  const profiles = (driverId: string) =>
    testApp.db
      .select()
      .from(driverPayoutProfiles)
      .where(eq(driverPayoutProfiles.driverId, driverId));

  it("refuses deletion with a wallet balance even with acknowledgeBalanceLoss", async () => {
    const driver = await readyDriver();
    const body = expectApiError(await remove(driver.token, true), 409, "wallet_balance");
    expect(body).toEqual({
      code: "wallet_balance",
      availableCents: RULES.DRIVER_REWARD_CENTS,
      pendingCents: 0,
      releasesAt: null,
    });
    expect(await profiles(driver.id)).toMatchObject([{ pixKey: "motorista@example.com" }]);
    const [sum] = await testApp.db
      .select({ cents: sql<number>`sum(${driverWalletEntries.amountCents})::int` })
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.driverId, driver.id));
    expect(sum?.cents).toBe(RULES.DRIVER_REWARD_CENTS);
    const forfeits = await testApp.db
      .select()
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.driverId, driver.id));
    expect(forfeits.some((entry) => entry.kind === "account_deleted_forfeit")).toBe(false);
  });

  it("keeps only the CPF after money was paid to it", async () => {
    const driver = await readyDriver();
    await withdraw(driver.token);
    expect((await remove(driver.token)).statusCode).toBe(204);
    expect(await profiles(driver.id)).toMatchObject([{ pixKey: null, pixKeyType: null }]);
  });
});
