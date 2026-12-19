import { randomInt, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { Logger } from "@nestjs/common";
import { isValidCpf, RULES } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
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
import {
  buildReplayDeps,
  formatDatabaseLabel,
  ReplayDeletionsError,
  readDeletedIds,
  runReplayDeletions,
} from "../admin/replay-deletions.js";
import {
  driverPayoutProfiles,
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
import { DriverWalletService } from "../payments/driver-wallet.service.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";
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
import {
  extractDeletedIds,
  MAX_REPLAY_IDS,
  type ReplayDeps,
  replayAccount,
} from "./deletion-replay.js";
import { SessionService } from "./session.service.js";

let testApp: TestApp;

const DATABASE_URL = "postgres://rastreio_app:super-secret@db.example.test:5432/rastreio_test";
const DATABASE_LABEL = formatDatabaseLabel(DATABASE_URL);
const DATABASE_LINE = `database=${DATABASE_LABEL}\n`;
const EMPTY_MESSAGE =
  "replay: no account deletion lines found in the log; pass --allow-empty to accept an empty log\n";

beforeAll(async () => {
  testApp = await createTestApp();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await testApp.app.close();
});

/** Real command wiring: shared `findDeletionBlocker` + `eraseAccountLocked`, not service methods. */
function realReplayDeps(): ReplayDeps {
  return buildReplayDeps(
    testApp.db,
    testApp.app.get(ShipperCreditService),
    testApp.app.get(DriverWalletService),
  );
}

function replayDeps(overrides: Partial<ReplayDeps> = {}): ReplayDeps {
  return { ...realReplayDeps(), ...overrides };
}

async function runReplayCommand(
  deps: ReplayDeps,
  ids: Iterable<string>,
  options: { dryRun?: boolean; allowEmpty?: boolean } = {},
): Promise<{ exitCode: number; output: string }> {
  let output = "";
  const exitCode = await runReplayDeletions(deps, ids, {
    dryRun: options.dryRun ?? false,
    allowEmpty: options.allowEmpty,
    database: DATABASE_LABEL,
    write: (line) => {
      output += line;
    },
  });
  return { exitCode, output };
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

async function payoutProfiles(driverId: string) {
  return testApp.db
    .select()
    .from(driverPayoutProfiles)
    .where(eq(driverPayoutProfiles.driverId, driverId));
}

/** A random valid CPF, unique enough to avoid the one-active-profile index across tests. */
function syntheticCpf(): string {
  const base = String(randomInt(100_000_000, 999_999_999));
  for (let tail = 0; tail < 100; tail++) {
    const cpf = base + String(tail).padStart(2, "0");
    if (isValidCpf(cpf)) return cpf;
  }
  throw new Error("no check digits");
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
  it("reads the log stream line by line, strips ANSI and deduplicates ids (AC-18.1)", async () => {
    const colored =
      `\x1b[32m[Nest] 1 - \x1b[39m12/19/2026, 10:00:00 AM \x1b[32mLOG\x1b[39m ` +
      `\x1b[33m[AccountDeletionService] \x1b[39m\x1b[32maccount deleted ${"11111111-1111-4111-8111-111111111111"}\x1b[39m\n`;
    const chunks = [
      colored,
      `[Nest] 2 - 12/19/2026, 10:00:01 AM LOG [AccountDeletionService] account deleted 22222222-`,
      "2222-4222-8222-222222222222\n",
      `[Nest] 3 - 12/19/2026, 10:00:02 AM LOG [AccountDeletionService] account deleted 11111111-1111-4111-8111-111111111111\r\n`,
      `[Nest] 4 - 12/19/2026, 10:00:03 AM LOG [AccountDeletionService] account deletion replayed 33333333-3333-4333-8333-333333333333\n`,
    ];

    const ids = await readDeletedIds(Readable.from(chunks));

    expect([...ids]).toEqual([
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
    ]);
  });

  it("deletes the driver and shipper through the command, prints forfeited cents and erases the payout profile (AC-18.2)", async () => {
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
    const driverCpf = syntheticCpf();
    await testApp.db.insert(driverPayoutProfiles).values({
      driverId: driver.user.id,
      cpf: driverCpf,
      pixKeyType: "random",
      pixKey: randomUUID(),
    });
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

    const { exitCode, output } = await runReplayCommand(
      realReplayDeps(),
      [driver.user.id, shipper.user.id],
      { dryRun: false },
    );

    expect(exitCode).toBe(0);
    expect(output).toBe(
      `${DATABASE_LINE}ids=2\n` +
        `${driver.user.id} deleted forfeited_cents=${RULES.DRIVER_REWARD_CENTS}\n` +
        `${shipper.user.id} deleted forfeited_cents=${RULES.LOAD_PRICE_CENTS}\n` +
        "replay: deleted=2 already_deleted=0 missing=0 blocked=0 failed=0\n",
    );
    expect(output).not.toContain("rastreio_app");
    expect(output).not.toContain("super-secret");
    expect(output).not.toContain(driver.email);
    expect(output).not.toContain(shipper.email);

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
    expect(await payoutProfiles(driver.user.id)).toEqual([]);
    // Only these accounts: the background outbox may send other loads' notices meanwhile.
    const recipients = new Set([driver.email, shipper.email]);
    expect(sendMail.mock.calls.filter(([mail]) => recipients.has(mail.to))).toEqual([]);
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

  it("keeps only the CPF of a driver with a paid withdrawal, like the normal deletion (AC-18.2)", async () => {
    const { driver } = await withCompletedLoad();
    await passRewardHold(driver.user.id);
    const driverCpf = syntheticCpf();
    await testApp.db.insert(driverPayoutProfiles).values({
      driverId: driver.user.id,
      cpf: driverCpf,
      pixKeyType: "random",
      pixKey: randomUUID(),
    });
    await testApp.db.insert(withdrawals).values({
      driverId: driver.user.id,
      requestId: randomUUID(),
      provider: "fake",
      amountCents: RULES.DRIVER_REWARD_CENTS,
      feeCents: 0,
    });
    await testApp.db
      .update(withdrawals)
      .set({ status: "paid", settledAt: sql`now()` })
      .where(eq(withdrawals.driverId, driver.user.id));

    const { exitCode, output } = await runReplayCommand(realReplayDeps(), [driver.user.id], {
      dryRun: false,
    });

    expect(exitCode).toBe(0);
    expect(output).toBe(
      `${DATABASE_LINE}ids=1\n` +
        `${driver.user.id} deleted forfeited_cents=0\n` +
        "replay: deleted=1 already_deleted=0 missing=0 blocked=0 failed=0\n",
    );
    expect(await payoutProfiles(driver.user.id)).toMatchObject([
      { cpf: driverCpf, pixKey: null, pixKeyType: null, pixKeyChangedAt: null },
    ]);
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

    const { exitCode, output } = await runReplayCommand(
      replayDeps(),
      [blocked.user.id, other.user.id],
      { dryRun: false },
    );

    expect(exitCode).toBe(1);
    expect(output).toBe(
      `${DATABASE_LINE}ids=2\n` +
        `${blocked.user.id} blocked active_load\n` +
        `${other.user.id} deleted forfeited_cents=0\n` +
        "replay: deleted=1 already_deleted=0 missing=0 blocked=1 failed=0\n",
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

    const { exitCode, output } = await runReplayCommand(replayDeps(), [driver.user.id], {
      dryRun: false,
    });

    expect(exitCode).toBe(1);
    expect(output).toBe(
      `${DATABASE_LINE}ids=1\n` +
        `${driver.user.id} blocked withdrawal_pending\n` +
        "replay: deleted=0 already_deleted=0 missing=0 blocked=1 failed=0\n",
    );
    expect(await userRow(testApp.db, driver.user.id)).toEqual(before);
    expect(await driverLedgerCents(driver.user.id)).toBe(0);
  });

  it("reports failed with only the error name and continues to the next account (AC-18.4)", async () => {
    const broken = await createUserWithSession(testApp.app, { role: "driver" });
    const healthy = await createUserWithSession(testApp.app, { role: "shipper" });
    const base = realReplayDeps();
    const deps = replayDeps({
      eraseLocked: (executor, userId) => {
        if (userId === broken.user.id) throw new TypeError(`boom for ${broken.email}`);
        return base.eraseLocked(executor, userId);
      },
    });

    const { exitCode, output } = await runReplayCommand(deps, [broken.user.id, healthy.user.id], {
      dryRun: false,
    });

    expect(exitCode).toBe(1);
    expect(output).toBe(
      `${DATABASE_LINE}ids=2\n` +
        `${broken.user.id} failed TypeError\n` +
        `${healthy.user.id} deleted forfeited_cents=0\n` +
        "replay: deleted=1 already_deleted=0 missing=0 blocked=0 failed=1\n",
    );
    expect(output).not.toContain(broken.email);
    expect((await userRow(testApp.db, broken.user.id))?.deletedAt).toBeNull();
    expect((await userRow(testApp.db, broken.user.id))?.email).toBe(broken.email);
    expect((await userRow(testApp.db, healthy.user.id))?.deletedAt).toBeInstanceOf(Date);
  });

  it("reports failed with only the Postgres error name, SQLSTATE and constraint (AC-18.4)", async () => {
    const broken = await createUserWithSession(testApp.app, { role: "driver" });
    const healthy = await createUserWithSession(testApp.app, { role: "shipper" });
    const base = realReplayDeps();
    const deps = replayDeps({
      eraseLocked: (executor, userId) => {
        if (userId !== broken.user.id) return base.eraseLocked(executor, userId);
        throw new postgres.PostgresError({
          message: `boom for ${broken.email}`,
          code: "23505",
          constraint_name: "users_email_unique",
          detail: `Key (email)=(${broken.email}) already exists.`,
          table_name: "users",
        });
      },
    });

    const { exitCode, output } = await runReplayCommand(deps, [broken.user.id, healthy.user.id], {
      dryRun: false,
    });

    expect(exitCode).toBe(1);
    expect(output).toBe(
      `${DATABASE_LINE}ids=2\n` +
        `${broken.user.id} failed PostgresError code=23505 constraint=users_email_unique\n` +
        `${healthy.user.id} deleted forfeited_cents=0\n` +
        "replay: deleted=1 already_deleted=0 missing=0 blocked=0 failed=1\n",
    );
    expect(output).not.toContain(broken.email);
    expect(output).not.toContain("boom");
    expect(output).not.toContain("Key (email)");
    expect(output).not.toContain("already exists");
  });

  it("stops before any write when the log has more than MAX_REPLAY_IDS distinct ids (AC-18.4)", async () => {
    const ids = Array.from(
      { length: MAX_REPLAY_IDS + 1 },
      (_, index) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`,
    );
    const log = ids.map((id) => `[AccountDeletionService] account deleted ${id}`).join("\n");
    expect(extractDeletedIds(log)).toHaveLength(MAX_REPLAY_IDS + 1);
    const deps: ReplayDeps = {
      db: testApp.db,
      findBlocker: () => {
        throw new Error("findBlocker must not run over the limit");
      },
      balanceCents: () => {
        throw new Error("balanceCents must not run over the limit");
      },
      eraseLocked: () => {
        throw new Error("eraseLocked must not run over the limit");
      },
    };
    let writes = 0;

    await expect(
      runReplayDeletions(deps, ids, {
        dryRun: false,
        database: DATABASE_LABEL,
        write: () => {
          writes += 1;
        },
      }),
    ).rejects.toBeInstanceOf(ReplayDeletionsError);
    expect(writes).toBe(0);
  });

  it("dry run returns would_delete with forfeited cents and rolls everything back (AC-18.5)", async () => {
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

    const { exitCode, output } = await runReplayCommand(replayDeps(), [driver.user.id], {
      dryRun: true,
    });

    expect(exitCode).toBe(0);
    expect(output).toBe(
      `${DATABASE_LINE}ids=1\n` +
        `${driver.user.id} would_delete forfeited_cents=${RULES.DRIVER_REWARD_CENTS}\n` +
        "replay: would_delete=1 already_deleted=0 missing=0 blocked=0 failed=0\n",
    );
    expect(await userRow(testApp.db, driver.user.id)).toEqual(before);
    expect(await credentialRows(driver.user.id)).toEqual(credentialsBefore);
    expect(await driverLedgerCents(driver.user.id)).toBe(RULES.DRIVER_REWARD_CENTS);
    expect((await userRow(testApp.db, shipper.user.id))?.deletedAt).toBeNull();
    expect(loggedText(spies)).not.toContain("account deletion replayed");
  });

  it("prints database and ids=0 and exits 2 on an empty log unless --allow-empty is passed (AC-18.7)", async () => {
    const emptyIds = await readDeletedIds(Readable.from([""]));
    expect(emptyIds.size).toBe(0);

    const refused = await runReplayCommand(realReplayDeps(), emptyIds);
    expect(refused.exitCode).toBe(2);
    expect(refused.output).toBe(`${DATABASE_LINE}ids=0\n${EMPTY_MESSAGE}`);

    const allowed = await runReplayCommand(realReplayDeps(), emptyIds, { allowEmpty: true });
    expect(allowed.exitCode).toBe(0);
    expect(allowed.output).toBe(
      `${DATABASE_LINE}ids=0\n` +
        "replay: deleted=0 already_deleted=0 missing=0 blocked=0 failed=0\n",
    );
  });
});
