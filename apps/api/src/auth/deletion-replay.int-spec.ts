import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import { RULES } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";
import { ReplayDeletionsError, runReplayDeletions } from "../admin/replay-deletions.js";
import {
  driverWalletEntries,
  emailTokens,
  sessions,
  shipperCreditBalances,
  shipperCreditEntries,
  userDevices,
  users,
  withdrawals,
} from "../db/schema.js";
import { Mailer } from "../mail/mailer.js";
import {
  createUserWithSession,
  issueEmailToken,
  mailsTo,
  markAccountDeleted,
  seedThrottle,
  storedThrottleRow,
  uniqueIp,
  userRow,
} from "../test/auth-fixtures.js";
import { insertCreditEntry, insertLoad } from "../test/load-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { AccountDeletionService } from "./account-deletion.service.js";
import {
  extractDeletedIds,
  MAX_REPLAY_IDS,
  type ReplayDeps,
  replayAccount,
} from "./deletion-replay.js";
import { SessionService } from "./session.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await testApp.app.close();
});

function replayDeps(overrides: Partial<ReplayDeps> = {}): ReplayDeps {
  const service = testApp.app.get(AccountDeletionService);
  return {
    db: testApp.db,
    findBlocker: (executor, user) => service.findBlocker(executor, user),
    eraseLocked: (executor, userId) => service.eraseLocked(executor, userId),
    ...overrides,
  };
}

function spyLogs(): MockInstance[] {
  return (["log", "warn", "error"] as const).map((level) =>
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {}),
  );
}

function loggedText(spies: MockInstance[]): string {
  return spies.flatMap((spy) => spy.mock.calls.flat().map(String)).join("\n");
}

/** Adds a second session, both email-token purposes and one device to an account. */
async function addCredentials(account: { user: { id: string } }): Promise<void> {
  const db = testApp.db;
  await testApp.app.get(SessionService).create(db, account.user.id);
  await issueEmailToken(testApp.app, account.user.id, "password_reset");
  await issueEmailToken(testApp.app, account.user.id, "email_verification");
  await db.insert(userDevices).values({
    userId: account.user.id,
    installationId: randomUUID(),
    platform: "ios",
    appVersion: "1.2.3",
    osVersion: "17.4",
  });
}

async function credentialRows(userId: string) {
  const [sessionsRow] = await testApp.db
    .select({ count: sql<number>`count(*)::int` })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  const [tokensRow] = await testApp.db
    .select({ count: sql<number>`count(*)::int` })
    .from(emailTokens)
    .where(eq(emailTokens.userId, userId));
  const [devicesRow] = await testApp.db
    .select({ count: sql<number>`count(*)::int` })
    .from(userDevices)
    .where(eq(userDevices.userId, userId));
  return {
    sessions: sessionsRow?.count ?? 0,
    emailTokens: tokensRow?.count ?? 0,
    userDevices: devicesRow?.count ?? 0,
  };
}

async function driverLedgerCents(driverId: string): Promise<number> {
  const [row] = await testApp.db
    .select({ cents: sql<number>`coalesce(sum(${driverWalletEntries.amountCents}), 0)::int` })
    .from(driverWalletEntries)
    .where(eq(driverWalletEntries.driverId, driverId));
  return row?.cents ?? 0;
}

async function shipperLedgerCents(shipperId: string): Promise<number> {
  const [row] = await testApp.db
    .select({ cents: sql<number>`coalesce(sum(${shipperCreditEntries.amountCents}), 0)::int` })
    .from(shipperCreditEntries)
    .where(eq(shipperCreditEntries.shipperId, shipperId));
  return row?.cents ?? 0;
}

/** Test-only time travel: moves the reward safety period into the past with triggers off. */
async function passRewardHold(driverId: string): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      sql`update driver_wallet_entries set available_at = now() - interval '1 minute' where driver_id = ${driverId}`,
    );
  });
}

async function withCompletedLoad() {
  const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
  const driver = await createUserWithSession(testApp.app, { role: "driver" });
  await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "closed",
  });
  return { shipper, driver };
}

describe("account deletion replay (part 18)", () => {
  it("deletes the driver and shipper again with zero balances from the ledger and no mail (AC-18.2)", async () => {
    const spies = spyLogs();
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    await testApp.db
      .update(users)
      .set({ name: "Motorista Teste" })
      .where(eq(users.id, driver.user.id));
    await testApp.db
      .update(users)
      .set({ name: "Embarcador Teste" })
      .where(eq(users.id, shipper.user.id));
    await addCredentials(driver);
    await addCredentials(shipper);
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    const cancelled = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "closed",
    });
    await insertCreditEntry(testApp.db, {
      shipperId: shipper.user.id,
      loadId: cancelled,
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
    });
    expect(await driverLedgerCents(driver.user.id)).toBe(RULES.DRIVER_REWARD_CENTS);
    expect(await shipperLedgerCents(shipper.user.id)).toBe(RULES.LOAD_PRICE_CENTS);
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "delete_account_email", { email: driver.email, ip }, 2);
    const throttleBefore = await storedThrottleRow(testApp.db, "delete_account_email", {
      email: driver.email,
      ip,
    });
    const sendMail = vi.spyOn(testApp.app.get(Mailer), "send");

    expect(await replayAccount(replayDeps(), driver.user.id, { dryRun: false })).toEqual({
      kind: "deleted",
    });
    expect(await replayAccount(replayDeps(), shipper.user.id, { dryRun: false })).toEqual({
      kind: "deleted",
    });

    for (const account of [driver, shipper]) {
      const row = await userRow(testApp.db, account.user.id);
      expect(row).toMatchObject({
        name: null,
        email: `deleted-${account.user.id}@invalid`,
        passwordHash: "!",
        emailVerifiedAt: null,
        passwordChangedAt: null,
      });
      expect(row?.deletedAt).toBeInstanceOf(Date);
      expect(await credentialRows(account.user.id)).toEqual({
        sessions: 0,
        emailTokens: 0,
        userDevices: 0,
      });
      expect(mailsTo(testApp.app, account.email)).toEqual([]);
    }
    expect(await driverLedgerCents(driver.user.id)).toBe(0);
    expect(await shipperLedgerCents(shipper.user.id)).toBe(0);
    const driverEntries = await testApp.db
      .select({ kind: driverWalletEntries.kind, amountCents: driverWalletEntries.amountCents })
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.driverId, driver.user.id));
    expect(driverEntries).toContainEqual({
      kind: "account_deleted_forfeit",
      amountCents: -RULES.DRIVER_REWARD_CENTS,
    });
    const [creditBalance] = await testApp.db
      .select({ balanceCents: shipperCreditBalances.balanceCents })
      .from(shipperCreditBalances)
      .where(eq(shipperCreditBalances.shipperId, shipper.user.id));
    expect(creditBalance?.balanceCents).toBe(0);
    expect(sendMail).not.toHaveBeenCalled();
    expect(
      await storedThrottleRow(testApp.db, "delete_account_email", { email: driver.email, ip }),
    ).toEqual(throttleBefore);

    const logged = loggedText(spies);
    expect(logged).toContain(`account deletion replayed ${driver.user.id}`);
    expect(logged).toContain(`account deletion replayed ${shipper.user.id}`);
    expect(logged).not.toContain("account deleted ");
    expect(logged).not.toContain(driver.email);
    expect(logged).not.toContain(shipper.email);
    expect(logged).not.toContain("Motorista Teste");
    expect(logged).not.toContain("Embarcador Teste");
  });

  it("returns already_deleted and missing without changing the database (AC-18.3)", async () => {
    const deleted = await createUserWithSession(testApp.app, { role: "driver" });
    await addCredentials(deleted);
    await markAccountDeleted(testApp.db, deleted.user.id);
    const before = await userRow(testApp.db, deleted.user.id);
    const credentialsBefore = await credentialRows(deleted.user.id);
    const devicesBefore = await testApp.db
      .select()
      .from(userDevices)
      .where(eq(userDevices.userId, deleted.user.id));
    const missingId = randomUUID();

    expect(await replayAccount(replayDeps(), deleted.user.id, { dryRun: false })).toEqual({
      kind: "already_deleted",
    });
    expect(await replayAccount(replayDeps(), missingId, { dryRun: false })).toEqual({
      kind: "missing",
    });

    expect(await userRow(testApp.db, deleted.user.id)).toEqual(before);
    expect(await credentialRows(deleted.user.id)).toEqual(credentialsBefore);
    expect(
      await testApp.db.select().from(userDevices).where(eq(userDevices.userId, deleted.user.id)),
    ).toEqual(devicesBefore);
    expect(await userRow(testApp.db, missingId)).toBeUndefined();
  });

  it("blocks an active load with no writes, deletes the other account and exits 1 (AC-18.4)", async () => {
    const blocked = await createUserWithSession(testApp.app, { role: "shipper" });
    const other = await createUserWithSession(testApp.app, { role: "shipper" });
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    await insertLoad(testApp.db, {
      shipperId: blocked.user.id,
      driverId: driver.user.id,
      status: "tracking",
    });
    const blockedBefore = await userRow(testApp.db, blocked.user.id);

    let output = "";
    const exitCode = await runReplayDeletions(
      replayDeps(),
      `account deleted ${blocked.user.id}\naccount deleted ${other.user.id}\n`,
      {
        dryRun: false,
        write: (line) => {
          output += line;
        },
      },
    );

    expect(exitCode).toBe(1);
    expect(output).toBe(
      `${blocked.user.id} blocked active_load\n${other.user.id} deleted\nreplay: deleted=1 already_deleted=0 missing=0 blocked=1 failed=0\n`,
    );
    expect(await userRow(testApp.db, blocked.user.id)).toEqual(blockedBefore);
    expect((await credentialRows(blocked.user.id)).sessions).toBe(1);
    expect((await userRow(testApp.db, other.user.id))?.deletedAt).toBeInstanceOf(Date);
  });

  it("blocks a pending withdrawal with no writes and exits 1 (AC-18.4)", async () => {
    const { driver } = await withCompletedLoad();
    await passRewardHold(driver.user.id);
    await testApp.db.insert(withdrawals).values({
      driverId: driver.user.id,
      requestId: randomUUID(),
      provider: "fake",
      amountCents: RULES.DRIVER_REWARD_CENTS,
      feeCents: 0,
    });
    const before = await userRow(testApp.db, driver.user.id);

    let output = "";
    const exitCode = await runReplayDeletions(replayDeps(), `account deleted ${driver.user.id}\n`, {
      dryRun: false,
      write: (line) => {
        output += line;
      },
    });

    expect(exitCode).toBe(1);
    expect(output).toBe(
      `${driver.user.id} blocked withdrawal_pending\nreplay: deleted=0 already_deleted=0 missing=0 blocked=1 failed=0\n`,
    );
    expect(await userRow(testApp.db, driver.user.id)).toEqual(before);
    expect(await driverLedgerCents(driver.user.id)).toBe(0);
  });

  it("reports failed with only the error name and continues to the next account (AC-18.4)", async () => {
    const broken = await createUserWithSession(testApp.app, { role: "driver" });
    const healthy = await createUserWithSession(testApp.app, { role: "shipper" });
    const service = testApp.app.get(AccountDeletionService);
    const deps = replayDeps({
      eraseLocked: (executor, userId) => {
        if (userId === broken.user.id) throw new TypeError(`boom for ${broken.email}`);
        return service.eraseLocked(executor, userId);
      },
    });

    let output = "";
    const exitCode = await runReplayDeletions(
      deps,
      `account deleted ${broken.user.id}\naccount deleted ${healthy.user.id}\n`,
      {
        dryRun: false,
        write: (line) => {
          output += line;
        },
      },
    );

    expect(exitCode).toBe(1);
    expect(output).toBe(
      `${broken.user.id} failed TypeError\n${healthy.user.id} deleted\nreplay: deleted=1 already_deleted=0 missing=0 blocked=0 failed=1\n`,
    );
    expect(output).not.toContain(broken.email);
    expect((await userRow(testApp.db, broken.user.id))?.deletedAt).toBeNull();
    expect((await userRow(testApp.db, broken.user.id))?.email).toBe(broken.email);
    expect((await userRow(testApp.db, healthy.user.id))?.deletedAt).toBeInstanceOf(Date);
  });

  it("stops before any write when the log has more than MAX_REPLAY_IDS distinct ids (AC-18.4)", async () => {
    const ids = Array.from(
      { length: MAX_REPLAY_IDS + 1 },
      (_, index) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`,
    );
    const log = ids.map((id) => `account deleted ${id}`).join("\n");
    expect(extractDeletedIds(log)).toHaveLength(MAX_REPLAY_IDS + 1);
    const deps: ReplayDeps = {
      db: testApp.db,
      findBlocker: () => {
        throw new Error("findBlocker must not run over the limit");
      },
      eraseLocked: () => {
        throw new Error("eraseLocked must not run over the limit");
      },
    };
    let writes = 0;

    await expect(
      runReplayDeletions(deps, log, {
        dryRun: false,
        write: () => {
          writes += 1;
        },
      }),
    ).rejects.toBeInstanceOf(ReplayDeletionsError);
    expect(writes).toBe(0);
  });

  it("dry run returns would_delete and rolls everything back (AC-18.5)", async () => {
    const spies = spyLogs();
    const { driver, shipper } = await withCompletedLoad();
    await addCredentials(driver);
    await testApp.db
      .update(users)
      .set({ name: "Motorista Ensaio" })
      .where(eq(users.id, driver.user.id));
    const before = await userRow(testApp.db, driver.user.id);
    const credentialsBefore = await credentialRows(driver.user.id);
    expect(await driverLedgerCents(driver.user.id)).toBe(RULES.DRIVER_REWARD_CENTS);

    let output = "";
    const exitCode = await runReplayDeletions(replayDeps(), `account deleted ${driver.user.id}\n`, {
      dryRun: true,
      write: (line) => {
        output += line;
      },
    });

    expect(exitCode).toBe(0);
    expect(output).toBe(
      `${driver.user.id} would_delete\nreplay: would_delete=1 already_deleted=0 missing=0 blocked=0 failed=0\n`,
    );
    expect(await userRow(testApp.db, driver.user.id)).toEqual(before);
    expect(await credentialRows(driver.user.id)).toEqual(credentialsBefore);
    expect(await driverLedgerCents(driver.user.id)).toBe(RULES.DRIVER_REWARD_CENTS);
    expect((await userRow(testApp.db, shipper.user.id))?.deletedAt).toBeNull();
    expect(loggedText(spies)).not.toContain("account deletion replayed");
  });
});
