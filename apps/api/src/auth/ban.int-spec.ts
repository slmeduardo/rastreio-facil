import { randomInt, randomUUID } from "node:crypto";
import { isValidCpf } from "@rastreio/shared";
import { desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  bannedCpfs,
  cashReconciliations,
  driverPayoutProfiles,
  sessions,
  users,
  withdrawals,
} from "../db/schema.js";
import { TEST_CPF_HASH_SECRET } from "../db/test-database.js";
import { FakePayoutProvider } from "../payments/fake-payout-provider.js";
import { PayoutProvider } from "../payments/payout-provider.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
  insertLoad,
  issueEmailToken,
  userRow,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { WalletService } from "../wallet/wallet.service.js";
import { BanService } from "./ban.service.js";
import { cpfHash } from "./cpf-hash.js";
import { SessionService } from "./session.service.js";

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

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

function login(email: string, password = FIXTURE_PASSWORD) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/login",
    payload: { email, password },
  });
}

function syntheticCpf(): string {
  const base = String(randomInt(100_000_000, 999_999_999));
  for (let tail = 0; tail < 100; tail++) {
    const cpf = base + String(tail).padStart(2, "0");
    if (isValidCpf(cpf)) return cpf;
  }
  throw new Error("no check digits");
}

const constraint = (name: string) => ({ cause: { constraint_name: name } });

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

/** A verified driver with a R$ 7 reward and a payout profile (CPF and Pix key). */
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
  const cpf = syntheticCpf();
  const key = await call(driver.token, "POST", "/driver/wallet/pix-key", {
    password: FIXTURE_PASSWORD,
    cpf,
    pixKeyType: "email",
    pixKey: "motorista@example.com",
  });
  expect(key.statusCode).toBe(200);
  await passPeriods(driver.user.id);
  return { ...driver, cpf, shipper };
}

function withdrawalBody() {
  return { requestId: randomUUID(), amountCents: 700, feeCents: 100 };
}

/** Runs one withdrawal of the R$ 7 reward and checks its final status. */
async function withdrawOnce(
  driver: { user: { id: string }; token: string },
  expected: "paid" | "failed" | "processing" = "paid",
): Promise<void> {
  await ensureWithdrawalsUnpaused();
  const res = await call(driver.token, "POST", "/driver/wallet/withdrawals", withdrawalBody());
  expect(res.statusCode).toBe(200);
  const [row] = await testApp.db
    .select({ status: withdrawals.status })
    .from(withdrawals)
    .where(eq(withdrawals.driverId, driver.user.id))
    .orderBy(desc(withdrawals.createdAt), desc(withdrawals.id))
    .limit(1);
  expect(row?.status).toBe(expected);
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

describe("account ban (AC-09.4)", () => {
  it("AC-09.4 bans the account, deletes its sessions, records the CPF hash and refuses login", async () => {
    const driver = await readyDriver();
    await withdrawOnce(driver);
    const bannedAtBefore = (await userRow(testApp.db, driver.user.id))?.bannedAt;
    expect(bannedAtBefore).toBeNull();
    const bans = testApp.app.get(BanService);

    await bans.ban(driver.user.id, "  Fraude confirmada  ");

    const row = await userRow(testApp.db, driver.user.id);
    expect(row?.bannedAt).toBeInstanceOf(Date);
    expect(row?.banReason).toBe("Fraude confirmada");
    const sessionsLeft = await testApp.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, driver.user.id));
    expect(sessionsLeft).toEqual([]);
    const cpfs = await testApp.db
      .select()
      .from(bannedCpfs)
      .where(eq(bannedCpfs.sourceUserId, driver.user.id));
    expect(cpfs).toHaveLength(1);
    expect(cpfs[0]?.cpfHash).toBe(cpfHash(TEST_CPF_HASH_SECRET, driver.cpf));
    expect(cpfs[0]?.cpfHash).toMatch(/^[0-9a-f]{64}$/);
    expect(cpfs[0]?.cpfHash).not.toContain(driver.cpf);

    // Repeating a ban is a no-op: the first ban and reason stay.
    await bans.ban(driver.user.id, "Outro motivo");
    const again = await userRow(testApp.db, driver.user.id);
    expect(again?.banReason).toBe("Fraude confirmada");
    expect(again?.bannedAt?.getTime()).toBe(row?.bannedAt?.getTime());

    // Login after the password check: wrong password stays the neutral credentials error.
    expectApiError(await login(driver.email, "senha errada"), 401, "invalid_credentials");
    expectApiError(await login(driver.email), 403, "account_banned");

    // The old token is gone with the sessions.
    expectApiError(await call(driver.token, "GET", "/auth/me"), 401, "unauthorized");

    // Defense in depth: if a session exists for a banned account, every route refuses it and
    // the wallet refuses the withdrawal even when called directly.
    const leakedToken = await testApp.app.get(SessionService).create(testApp.db, driver.user.id);
    expectApiError(await call(leakedToken, "GET", "/auth/me"), 403, "account_banned");
    expectApiError(
      await call(leakedToken, "POST", "/driver/wallet/withdrawals", withdrawalBody()),
      403,
      "account_banned",
    );
    const wallet = testApp.app.get(WalletService);
    await expect(wallet.withdraw(driver.user.id, withdrawalBody())).rejects.toMatchObject({
      response: { code: "account_banned" },
    });
  });

  it("AC-09.4 refuses a password reset confirm for a banned account without a session or password change", async () => {
    const driver = await newUser("driver");
    const token = await issueEmailToken(testApp.app, driver.user.id, "password_reset");
    const before = await userRow(testApp.db, driver.user.id);
    await testApp.app.get(BanService).ban(driver.user.id, "Fraude confirmada");

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/password-reset/confirm",
      payload: { token, password: "a brand new password" },
    });

    expectApiError(res, 403, "account_banned");
    const after = await userRow(testApp.db, driver.user.id);
    expect(after?.passwordHash).toBe(before?.passwordHash);
    expect(after?.passwordChangedAt).toBeNull();
    const sessionsLeft = await testApp.db
      .select()
      .from(sessions)
      .where(eq(sessions.userId, driver.user.id));
    expect(sessionsLeft).toEqual([]);
    expectApiError(await login(driver.email, FIXTURE_PASSWORD), 403, "account_banned");
    expectApiError(await login(driver.email, "a brand new password"), 401, "invalid_credentials");
  });

  it("AC-09.4 refuses clearing or changing a ban in the database", async () => {
    const driver = await readyDriver();
    await testApp.app.get(BanService).ban(driver.user.id, "Fraude confirmada");
    const banned = await userRow(testApp.db, driver.user.id);

    await expect(
      testApp.db
        .update(users)
        .set({ bannedAt: null, banReason: null })
        .where(eq(users.id, driver.user.id)),
    ).rejects.toMatchObject(constraint("users_ban_immutable"));
    await expect(
      testApp.db
        .update(users)
        .set({ bannedAt: sql`now() - interval '1 day'`, banReason: "Outro motivo" })
        .where(eq(users.id, driver.user.id)),
    ).rejects.toMatchObject(constraint("users_ban_immutable"));
    const after = await userRow(testApp.db, driver.user.id);
    expect(after?.banReason).toBe("Fraude confirmada");
    expect(after?.bannedAt?.getTime()).toBe(banned?.bannedAt?.getTime());
  });
});

describe("banned CPF (AC-09.5)", () => {
  it("AC-22.2 records the CPF hash only when the account had a paid withdrawal", async () => {
    const bans = testApp.app.get(BanService);

    const withoutWithdrawal = await readyDriver();
    await bans.ban(withoutWithdrawal.user.id, "Fraude confirmada");
    expect(await userRow(testApp.db, withoutWithdrawal.user.id)).toMatchObject({
      banReason: "Fraude confirmada",
    });
    const none = await testApp.db
      .select()
      .from(bannedCpfs)
      .where(eq(bannedCpfs.sourceUserId, withoutWithdrawal.user.id));
    expect(none).toEqual([]);

    const failedOnly = await readyDriver();
    testApp.app.get<FakePayoutProvider>(PayoutProvider).failNext("rejected");
    await withdrawOnce(failedOnly, "failed");
    await bans.ban(failedOnly.user.id, "Fraude confirmada");
    const failedRows = await testApp.db
      .select()
      .from(bannedCpfs)
      .where(eq(bannedCpfs.sourceUserId, failedOnly.user.id));
    expect(failedRows).toEqual([]);

    const paid = await readyDriver();
    await withdrawOnce(paid, "paid");
    await bans.ban(paid.user.id, "Fraude confirmada");
    const paidRows = await testApp.db
      .select()
      .from(bannedCpfs)
      .where(eq(bannedCpfs.sourceUserId, paid.user.id));
    expect(paidRows).toHaveLength(1);
    expect(paidRows[0]?.cpfHash).toBe(cpfHash(TEST_CPF_HASH_SECRET, paid.cpf));
  });

  it("AC-22.2 records the CPF when a payout in flight at the ban is paid later", async () => {
    const driver = await readyDriver();
    testApp.app.get<FakePayoutProvider>(PayoutProvider).failNext("unavailable");
    await withdrawOnce(driver, "processing");
    await testApp.app.get(BanService).ban(driver.user.id, "Fraude confirmada");
    const before = await testApp.db
      .select()
      .from(bannedCpfs)
      .where(eq(bannedCpfs.sourceUserId, driver.user.id));
    expect(before).toEqual([]);
    const [row] = await testApp.db
      .select({ id: withdrawals.id })
      .from(withdrawals)
      .where(eq(withdrawals.driverId, driver.user.id));
    if (!row) throw new Error("no withdrawal");

    await testApp.app.get(WalletService).settle(row.id);

    const after = await testApp.db
      .select()
      .from(bannedCpfs)
      .where(eq(bannedCpfs.sourceUserId, driver.user.id));
    expect(after).toHaveLength(1);
    expect(after[0]?.cpfHash).toBe(cpfHash(TEST_CPF_HASH_SECRET, driver.cpf));
  });

  it("AC-09.5 refuses another account's payout profile with the banned CPF", async () => {
    const banned = await readyDriver();
    await withdrawOnce(banned);
    await testApp.app.get(BanService).ban(banned.user.id, "Fraude confirmada");
    const other = await newUser("driver");

    const res = await call(other.token, "POST", "/driver/wallet/pix-key", {
      password: FIXTURE_PASSWORD,
      cpf: banned.cpf,
      pixKeyType: "email",
      pixKey: "outro@example.com",
    });

    expectApiError(res, 409, "cpf_banned");
    const profiles = await testApp.db
      .select()
      .from(driverPayoutProfiles)
      .where(eq(driverPayoutProfiles.driverId, other.user.id));
    expect(profiles).toEqual([]);
  });

  it("AC-09.5 refuses a withdrawal with the banned CPF even in an existing profile", async () => {
    const banned = await readyDriver();
    await withdrawOnce(banned);
    await testApp.app.get(BanService).ban(banned.user.id, "Fraude confirmada");
    const other = await newUser("driver");
    await testApp.db
      .update(users)
      .set({ emailVerifiedAt: sql`now()` })
      .where(eq(users.id, other.user.id));
    // Synthetic legacy profile: the CPF is banned, without a Pix key (the unique index only
    // covers profiles with a key set).
    await testApp.db
      .insert(driverPayoutProfiles)
      .values({ driverId: other.user.id, cpf: banned.cpf });
    await ensureWithdrawalsUnpaused();

    expectApiError(
      await call(other.token, "POST", "/driver/wallet/withdrawals", withdrawalBody()),
      409,
      "cpf_banned",
    );
  });
});
