import { randomInt, randomUUID } from "node:crypto";
import { Logger, UnauthorizedException } from "@nestjs/common";
import {
  ACCOUNT_DELETION_BLOCKING_STATUSES,
  authResponseSchema,
  CODE_ALPHABET,
  CURRENT_TERMS_VERSION,
  isValidCpf,
  RULES,
  type UserRole,
  VERIFY_EMAIL_PATH,
} from "@rastreio/shared";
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
import { CapacityExceededError } from "../common/http-errors.js";
import {
  admins,
  bannedCpfs,
  bannedInstallations,
  deliveryReceipts,
  driverPayoutProfiles,
  driverWalletEntries,
  emailTokens,
  fraudFlags,
  loadCodes,
  loads,
  moneyRequests,
  rewardHolds,
  sessions,
  termsAcceptances,
  userDevices,
  users,
  withdrawals,
} from "../db/schema.js";
import { assertDefaultInjectIpUnused } from "../db/test-database.js";
import { Mailer } from "../mail/mailer.js";
import {
  createUserWithSession,
  emailTokenRows,
  expectApiError,
  FIXTURE_PASSWORD,
  gateNextHash,
  inject,
  insertLoad,
  issueEmailToken,
  mailsTo,
  seedThrottle,
  throttleRow,
  tokenFromMail,
  uniqueEmail,
  uniqueIp,
  userRow,
} from "../test/auth-fixtures.js";
import { insertCreditEntry } from "../test/load-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { ACCOUNT_DELETION_INVENTORY } from "./account-deletion.inventory.js";
import { ACCOUNT_DELETION_SUBJECT } from "./account-deletion.mail.js";
import { AccountDeletionService } from "./account-deletion.service.js";
import {
  ACTIVE_LOAD_STATUSES_BY_ROLE,
  THROTTLE_RULES,
  type ThrottleScope,
} from "./auth.constants.js";
import { AuthService } from "./auth.service.js";
import { EmailTokenService } from "./email-token.service.js";
import { hashLimiter } from "./password.js";
import { PasswordResetService } from "./password-reset.service.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";

/**
 * Account deletion over HTTP (plan 0008). Every request to a throttled route goes through `inject`
 * (unique client IP); every check filters by the test's own user, email or load. The races use a
 * gate on the next password hash (`gateNextHash`) or a spy that runs the other request at a fixed
 * point, never timing.
 */

const NEW_PASSWORD = "a brand new password";
/** `SUPPORT_EMAIL` of vitest.integration.config.ts. */
const SUPPORT_EMAIL = "suporte@example.com";
/** Every throttle scope keyed by the email: all cleared after the deletion (decision 3). */
const EMAIL_SCOPES = [
  "login_email",
  "login_email_ip",
  "reset_request_email",
  "verify_request_email",
  "delete_account_email",
  "link_code_email",
  "wallet_password_email",
] as const satisfies readonly ThrottleScope[];

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  try {
    await assertDefaultInjectIpUnused(testApp.db);
  } finally {
    await testApp.app.close();
  }
});

function account(role: UserRole = "driver") {
  return createUserWithSession(testApp.app, { role });
}

function deleteAccount(session: string, password = FIXTURE_PASSWORD, remoteAddress?: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/account/delete",
    headers: { authorization: `Bearer ${session}` },
    payload: { password, acknowledgeBalanceLoss: true },
    remoteAddress,
  });
}

function me(session: string) {
  return testApp.app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { authorization: `Bearer ${session}` },
  });
}

function login(email: string, password = FIXTURE_PASSWORD) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/login",
    payload: { email, password },
  });
}

function signup(email: string, role: UserRole) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/signup",
    payload: {
      name: "Ricardo",
      email,
      password: NEW_PASSWORD,
      role,
      acceptedTermsVersion: CURRENT_TERMS_VERSION,
    },
  });
}

function requestReset(email: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/password-reset/request",
    payload: { email },
  });
}

function confirmReset(token: string, password = NEW_PASSWORD) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/password-reset/confirm",
    payload: { token, password },
  });
}

function confirmVerification(token: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/email-verification/confirm",
    payload: { token },
  });
}

/** Asks for a password reset link and returns its token. */
async function resetToken(email: string): Promise<string> {
  expect((await requestReset(email)).statusCode).toBe(202);
  const last = mailsTo(testApp.app, email).at(-1);
  if (!last) throw new Error("no email sent");
  return tokenFromMail(last);
}

/** Asks for an email verification link with the session and returns its token. */
async function verificationToken(session: string, email: string): Promise<string> {
  const res = await inject(testApp.app, {
    method: "POST",
    url: "/auth/email-verification/request",
    headers: { authorization: `Bearer ${session}` },
  });
  expect(res.statusCode).toBe(202);
  const last = mailsTo(testApp.app, email).at(-1);
  if (!last) throw new Error("no email sent");
  return tokenFromMail(last, VERIFY_EMAIL_PATH);
}

async function sessionCount(userId: string): Promise<number> {
  const rows = await testApp.db
    .select({ id: sessions.id })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  return rows.length;
}

/** A load code in the alphabet of `load_codes_format`, random enough not to collide. */
function randomLoadCode(): string {
  return Array.from(
    { length: RULES.CODE_LENGTH },
    () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)],
  ).join("");
}

/** A random valid CPF: payout profiles never share a CPF across tests. */
function validCpf(): string {
  const base = String(randomInt(100_000_000, 999_999_999));
  for (let tail = 0; tail < 100; tail++) {
    const cpf = base + String(tail).padStart(2, "0");
    if (isValidCpf(cpf)) return cpf;
  }
  throw new Error("no check digits");
}

/** The rows that point to `userId` through each FK of the inventory, keyed like the inventory. */
async function rowsByForeignKey(userId: string): Promise<Record<string, unknown[]>> {
  const result: Record<string, unknown[]> = {};
  for (const fk of Object.keys(ACCOUNT_DELETION_INVENTORY.userForeignKeys)) {
    const [table = "", column = ""] = fk.split(".");
    const rows = await testApp.db.execute(
      sql`select * from ${sql.identifier(table)} where ${sql.identifier(column)} = ${userId} order by 1`,
    );
    result[fk] = Array.from(rows);
  }
  return result;
}

/**
 * A driver with everything the inventory lists: 2 sessions, a token of each purpose, verified and
 * with a password change, an acceptance of the terms, a closed load as driver with the code it used, a delivery receipt,
 * a closed load as shipper with the credit it gave back (so every FK has a row) and one counter in
 * each email scope.
 */
async function fullAccount() {
  const base = await account("driver");
  const { db } = testApp;
  const userId = base.user.id;
  const otherSession = await testApp.app.get(SessionService).create(db, userId);
  const passwordResetToken = await issueEmailToken(testApp.app, userId, "password_reset");
  const emailVerificationToken = await issueEmailToken(testApp.app, userId, "email_verification");
  await db
    .update(users)
    .set({ emailVerifiedAt: sql`now()`, passwordChangedAt: sql`now()` })
    .where(eq(users.id, userId));
  await db.insert(termsAcceptances).values({ userId, termsVersion: CURRENT_TERMS_VERSION });
  const shipper = await account("shipper");
  const loadId = await insertLoad(db, {
    shipperId: shipper.user.id,
    driverId: userId,
    status: "closed",
  });
  await db.insert(loadCodes).values({
    loadId,
    code: randomLoadCode(),
    status: "used",
    expiresAt: sql`now() + interval '1 day'`,
    usedAt: sql`now()`,
    usedBy: userId,
  });
  const delivered = await insertLoad(db, {
    shipperId: shipper.user.id,
    driverId: userId,
    status: "tracking",
  });
  await db.insert(deliveryReceipts).values({
    loadId: delivered,
    driverId: userId,
    takenAt: sql`now()`,
    lat: -22.9,
    lng: -43.2,
    storageKey: `${randomUUID()}.jpg`,
    sizeBytes: 1,
  });
  await db
    .update(loads)
    .set({
      status: "closed",
      outcome: "completed",
      closedAt: sql`now()`,
      closedBy: "receipt",
      coveragePercent: 100,
    })
    .where(eq(loads.id, delivered));
  const cpf = validCpf();
  await db
    .insert(driverPayoutProfiles)
    .values({ driverId: userId, cpf, pixKeyType: "random", pixKey: randomUUID() });
  // A reward hold (part 27): kept pointing to the pseudonym after deletion, like the other records.
  // Created while the reward is still in its safety period, then aged below with the time travel.
  await db.insert(rewardHolds).values({ loadId, driverId: userId, reason: "pix_returned" });
  // Test-only: as superuser with triggers off, ends the safety period of the rewards and the hold.
  await db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      sql`update driver_wallet_entries set available_at = now() - interval '1 minute' where driver_id = ${userId}`,
    );
    await tx.execute(
      sql`update reward_holds set created_at = now() - interval '8 days' where load_id = ${loadId}`,
    );
  });
  // A money request of support (part 28): another financial record kept after deletion.
  // Created before the CPF ban below, which makes the account an invalid payout target.
  const [requester] = await db
    .insert(admins)
    .values({
      email: `requester-${randomUUID()}@example.com`,
      passwordHash: "hash",
      role: "superadmin",
    })
    .returning({ id: admins.id });
  if (!requester) throw new Error("insert returned no row");
  await db.insert(moneyRequests).values({
    kind: "reserve_payout",
    amountCents: 1,
    userId,
    reason: "saldo residual",
    requestedBy: requester.id,
  });
  // Fraud records (part 09): a banned CPF hash and one flag of each user column, kept after deletion.
  await db.insert(bannedCpfs).values({
    cpfHash: `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`,
    sourceUserId: userId,
  });
  // Device records (part 17): one device and one banned installation of the account.
  await db.insert(userDevices).values({
    userId,
    installationId: randomUUID(),
    platform: "ios",
    appVersion: "1.2.3",
    osVersion: "17.4",
  });
  await db.insert(bannedInstallations).values({
    installationId: randomUUID(),
    sourceUserId: userId,
  });
  await db.insert(fraudFlags).values([
    {
      kind: "many_releases",
      dedupeKey: `account-deletion-${randomUUID()}`,
      userId,
      details: { releases: 3 },
    },
    {
      kind: "repeated_pair",
      dedupeKey: `account-deletion-${randomUUID()}`,
      userId: shipper.user.id,
      otherUserId: userId,
      details: { loads: 5 },
    },
  ]);
  // A paid withdrawal of both rewards: the wallet balance is zero, so deletion succeeds and keeps
  // only the CPF (the wallet is never forfeited through the HTTP path, part 27).
  const [paidWithdrawal] = await db
    .insert(withdrawals)
    .values({
      driverId: userId,
      requestId: randomUUID(),
      provider: "fake",
      amountCents: RULES.DRIVER_REWARD_CENTS * 2,
      feeCents: 0,
    })
    .returning({ id: withdrawals.id });
  if (!paidWithdrawal) throw new Error("insert returned no row");
  await db
    .update(withdrawals)
    .set({ status: "paid", settledAt: sql`now()` })
    .where(eq(withdrawals.id, paidWithdrawal.id));
  const cancelled = await insertLoad(db, { shipperId: userId, status: "closed" });
  await insertCreditEntry(db, {
    shipperId: userId,
    loadId: cancelled,
    kind: "cancelled",
    amountCents: RULES.LOAD_PRICE_CENTS,
  });
  const ip = uniqueIp();
  for (const scope of EMAIL_SCOPES) {
    await seedThrottle(db, scope, { email: base.email, ip }, 1);
  }
  return { ...base, cpf, otherSession, passwordResetToken, emailVerificationToken, ip };
}

function spyLogs(): MockInstance[] {
  return (["log", "warn", "error"] as const).map((level) =>
    vi.spyOn(Logger.prototype, level).mockImplementation(() => {}),
  );
}

function loggedText(spies: MockInstance[]): string {
  return spies.flatMap((spy) => spy.mock.calls.flat().map(String)).join("\n");
}

describe("POST /auth/account/delete: success", () => {
  it("AC-03.4 deletes the name of an account along with the personal data", async () => {
    const spies = spyLogs();
    const { user, token } = await account();
    await testApp.db.update(users).set({ name: "Ricardo" }).where(eq(users.id, user.id));
    expect((await userRow(testApp.db, user.id))?.name).toBe("Ricardo");

    const res = await deleteAccount(token);

    expect(res.statusCode).toBe(204);
    expect((await userRow(testApp.db, user.id))?.name).toBeNull();
    expect(loggedText(spies)).not.toContain("Ricardo");
  });

  it("AC-03.4 refuses in the database a deleted account that keeps its name (users_deleted_anonymized)", async () => {
    const { user } = await account();
    await testApp.db.update(users).set({ name: "Ricardo" }).where(eq(users.id, user.id));

    await expect(
      testApp.db
        .update(users)
        .set({
          email: sql`'deleted-' || ${users.id}::text || '@invalid'`,
          passwordHash: "!",
          emailVerifiedAt: null,
          passwordChangedAt: null,
          deletedAt: sql`now()`,
        })
        .where(eq(users.id, user.id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "users_deleted_anonymized" } });

    expect(await userRow(testApp.db, user.id)).toMatchObject({
      name: "Ricardo",
      deletedAt: null,
    });
  });

  it("answers 204, pseudonymizes the row and treats every FK as the inventory says", async () => {
    const acc = await fullAccount();
    const before = await userRow(testApp.db, acc.user.id);
    const fksBefore = await rowsByForeignKey(acc.user.id);
    for (const [fk, rows] of Object.entries(fksBefore)) {
      expect(rows.length, `${fk} has no row to prove its fate`).toBeGreaterThan(0);
    }

    const res = await deleteAccount(acc.token, FIXTURE_PASSWORD, acc.ip);

    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");
    const after = await userRow(testApp.db, acc.user.id);
    expect(after).toMatchObject({
      id: acc.user.id,
      email: `deleted-${acc.user.id}@invalid`,
      passwordHash: "!",
      emailVerifiedAt: null,
      passwordChangedAt: null,
      role: "driver",
      createdAt: before?.createdAt,
    });
    expect(after?.deletedAt).toBeInstanceOf(Date);
    const fksAfter = await rowsByForeignKey(acc.user.id);
    for (const [fk, { onDelete }] of Object.entries(ACCOUNT_DELETION_INVENTORY.userForeignKeys)) {
      // The shipper credit is given up: one more entry, and the balance row goes to zero. The
      // driver wallet was emptied by a paid withdrawal, so no forfeit entry is written; the CPF
      // stays after a paid withdrawal, without the key.
      if (fk === "shipper_credit_balances.shipper_id") {
        expect(fksAfter[fk], fk).toMatchObject([{ balance_cents: 0 }]);
      } else if (fk === "shipper_credit_entries.shipper_id") {
        expect(fksAfter[fk], fk).toHaveLength((fksBefore[fk]?.length ?? 0) + 1);
        expect(fksAfter[fk], fk).toEqual(expect.arrayContaining(fksBefore[fk] ?? []));
      } else if (fk === "driver_wallet_entries.driver_id") {
        expect(fksAfter[fk], fk).toEqual(fksBefore[fk]);
      } else if (fk === "driver_payout_profiles.driver_id") {
        expect(fksAfter[fk], fk).toHaveLength(1);
        expect(fksAfter[fk]?.[0]).toMatchObject({
          cpf: acc.cpf,
          pix_key: null,
          pix_key_type: null,
        });
      } else {
        expect(fksAfter[fk], fk).toEqual(onDelete === "deleted" ? [] : fksBefore[fk]);
      }
    }
    for (const scope of EMAIL_SCOPES) {
      expect(
        await throttleRow(testApp.db, scope, { email: acc.email, ip: acc.ip }),
        scope,
      ).toBeUndefined();
    }
  });

  it("logs `account deleted <uuid>` once and never the email", async () => {
    const spies = spyLogs();
    const { user, email, token } = await account();

    expect((await deleteAccount(token)).statusCode).toBe(204);

    const logged = loggedText(spies);
    expect(logged.match(/account deleted /g)).toHaveLength(1);
    expect(logged).toContain(`account deleted ${user.id}`);
    expect(logged).not.toContain(email);
  });

  it("sends one notice to the old address, without a link, quoting SUPPORT_EMAIL", async () => {
    const { email, token } = await account();

    expect((await deleteAccount(token)).statusCode).toBe(204);

    const mails = mailsTo(testApp.app, email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toBe(ACCOUNT_DELETION_SUBJECT);
    expect(mails[0]?.text).toContain(`nos avise em ${SUPPORT_EMAIL}.`);
    expect(mails[0]?.text).not.toContain("http");
  });

  it.each<UserRole>(["shipper", "driver"])("lets a %s delete the account", async (role) => {
    const { user, token } = await account(role);

    expect((await deleteAccount(token)).statusCode).toBe(204);
    expect((await userRow(testApp.db, user.id))?.deletedAt).toBeInstanceOf(Date);
  });

  it("logs out every device: both sessions answer 401", async () => {
    const acc = await fullAccount();

    expect((await deleteAccount(acc.token)).statusCode).toBe(204);

    expectApiError(await me(acc.token), 401, "unauthorized");
    expectApiError(await me(acc.otherSession), 401, "unauthorized");
  });

  it("kills the pending links: new password and verification answer 400 invalid_token", async () => {
    const acc = await fullAccount();

    expect((await deleteAccount(acc.token)).statusCode).toBe(204);

    expectApiError(await confirmReset(acc.passwordResetToken), 400, "invalid_token");
    expectApiError(await confirmVerification(acc.emailVerificationToken), 400, "invalid_token");
  });

  it("never comes back: no login and no password reset, by the old or the deleted address", async () => {
    const { user, email, token } = await account();
    expect((await deleteAccount(token)).statusCode).toBe(204);
    const deletedEmail = `deleted-${user.id}@invalid`;

    expectApiError(await login(email), 401, "invalid_credentials");
    expect((await requestReset(email)).statusCode).toBe(202);
    expect(mailsTo(testApp.app, email).map((mail) => mail.subject)).toEqual([
      ACCOUNT_DELETION_SUBJECT,
    ]);
    // `.invalid` has no dot after the at sign: the pipe refuses it before the services, so the
    // filters are proven on the services themselves.
    expectApiError(await login(deletedEmail, "!"), 400, "invalid_body");
    await expect(
      testApp.app.get(AuthService).login({ email: deletedEmail, password: "!" }, uniqueIp()),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await testApp.app.get(PasswordResetService).request({ email: deletedEmail }, uniqueIp());
    expect(mailsTo(testApp.app, deletedEmail)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual([]);
  });

  it("frees the email: a new signup gets a new id, even with another role", async () => {
    const { user, email, token } = await account("driver");
    expect((await deleteAccount(token)).statusCode).toBe(204);

    const res = await signup(email, "shipper");

    expect(res.statusCode).toBe(201);
    const created = authResponseSchema.parse(JSON.parse(res.body)).user;
    expect(created.id).not.toBe(user.id);
    expect(created).toMatchObject({ email, role: "shipper", emailVerified: false });
  });
});

describe("POST /auth/account/delete: refusals", () => {
  it("answers 403 invalid_credentials to a wrong password, changing nothing", async () => {
    const { user, email, token } = await account();
    const before = await userRow(testApp.db, user.id);

    const res = await deleteAccount(token, "not the password");

    expectApiError(res, 403, "invalid_credentials");
    expect(await userRow(testApp.db, user.id)).toEqual(before);
    expect((await me(token)).statusCode).toBe(200);
    expect((await throttleRow(testApp.db, "delete_account_email", { email }))?.attempts).toBe(1);
  });

  it("refuses the 6th attempt in an hour with 429 and Retry-After, without a hash (rule 11)", async () => {
    const { user, token } = await account();
    for (let i = 0; i < THROTTLE_RULES.delete_account_email.limit; i += 1) {
      expectApiError(await deleteAccount(token, "not the password"), 403, "invalid_credentials");
    }
    const run = vi.spyOn(hashLimiter, "run");

    const res = await deleteAccount(token);

    expectApiError(res, 429, "too_many_attempts");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(run).not.toHaveBeenCalled();
    expect((await userRow(testApp.db, user.id))?.deletedAt).toBeNull();
  });

  it("answers 503 with Retry-After: 1 when the hash queue is full, without spending an attempt", async () => {
    const { user, email, token } = await account();
    vi.spyOn(hashLimiter, "run").mockRejectedValueOnce(new CapacityExceededError());

    const res = await deleteAccount(token);

    expectApiError(res, 503, "service_unavailable");
    expect(res.headers["retry-after"]).toBe("1");
    expect(await throttleRow(testApp.db, "delete_account_email", { email })).toBeUndefined();
    expect((await userRow(testApp.db, user.id))?.deletedAt).toBeNull();
  });

  it("answers 401 without a session", async () => {
    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/account/delete",
      payload: { password: FIXTURE_PASSWORD },
    });

    expectApiError(res, 401, "unauthorized");
  });

  it.each<[string, Record<string, unknown>]>([
    ["no password", {}],
    ["an empty password", { password: "" }],
    ["a password of 129 characters", { password: "a".repeat(129) }],
  ])("answers 400 invalid_body to %s, without taking an attempt", async (_label, payload) => {
    const { email, token } = await account();

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/account/delete",
      headers: { authorization: `Bearer ${token}` },
      payload,
    });

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["password"],
    });
    expect(await throttleRow(testApp.db, "delete_account_email", { email })).toBeUndefined();
  });

  it("answers 415 to a text/plain body", async () => {
    const { token } = await account();

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/account/delete",
      headers: { authorization: `Bearer ${token}`, "content-type": "text/plain" },
      payload: FIXTURE_PASSWORD,
    });

    expectApiError(res, 415, "bad_request");
  });
});

describe("active loads (rules 5.3 and 8)", () => {
  const blocking = [
    ...ACTIVE_LOAD_STATUSES_BY_ROLE.shipper.map((status) => ["shipper", status] as const),
    ...ACTIVE_LOAD_STATUSES_BY_ROLE.driver.map((status) => ["driver", status] as const),
  ];

  /** The account under test, the other side of the load, and the load itself. */
  async function withLoad(role: UserRole, status: (typeof loads.$inferSelect)["status"]) {
    const acc = await account(role);
    const other = await account(role === "shipper" ? "driver" : "shipper");
    const shipperId = role === "shipper" ? acc.user.id : other.user.id;
    const driverId = role === "driver" ? acc.user.id : other.user.id;
    const needsDriver = status === "linked" || status === "tracking" || role === "driver";
    const loadId = await insertLoad(testApp.db, {
      shipperId,
      driverId: needsDriver ? driverId : undefined,
      status,
    });
    if (role === "driver" && status === "closed") {
      // A completed load credits the wallet; pay it out so only the closed load is under test.
      await testApp.db.transaction(async (tx) => {
        await tx.execute(sql`set local session_replication_role = replica`);
        await tx.execute(
          sql`update driver_wallet_entries set available_at = now() - interval '1 minute' where driver_id = ${driverId}`,
        );
      });
      const [paid] = await testApp.db
        .insert(withdrawals)
        .values({
          driverId,
          requestId: randomUUID(),
          provider: "fake",
          amountCents: RULES.DRIVER_REWARD_CENTS,
          feeCents: 0,
        })
        .returning({ id: withdrawals.id });
      if (!paid) throw new Error("insert returned no row");
      await testApp.db
        .update(withdrawals)
        .set({ status: "paid", settledAt: sql`now()` })
        .where(eq(withdrawals.id, paid.id));
    }
    return { ...acc, loadId };
  }

  async function loadRow(loadId: string) {
    const [row] = await testApp.db.select().from(loads).where(eq(loads.id, loadId));
    return row;
  }

  it.each(blocking)(
    "refuses a %s with a %s load: 409 active_load, nothing changes",
    async (role, status) => {
      const { user, email, token, loadId } = await withLoad(role, status);
      const before = await userRow(testApp.db, user.id);
      const loadBefore = await loadRow(loadId);

      const res = await deleteAccount(token);

      expect(res.statusCode).toBe(409);
      expect(JSON.parse(res.body)).toEqual({ code: "active_load", loadStatus: status });
      expect(ACCOUNT_DELETION_BLOCKING_STATUSES).toContain(status);
      expect(await userRow(testApp.db, user.id)).toEqual(before);
      expect(await loadRow(loadId)).toEqual(loadBefore);
      expect((await me(token)).statusCode).toBe(200);
      expect(mailsTo(testApp.app, email)).toEqual([]);
      // The password was right: the attempt is cleared.
      expect(await throttleRow(testApp.db, "delete_account_email", { email })).toBeUndefined();
    },
  );

  it.each([
    ["shipper", "closed"],
    ["shipper", "payment_expired"],
    ["driver", "closed"],
  ] as const)(
    "lets a %s with a %s load leave, keeping the load as it was",
    async (role, status) => {
      const { user, token, loadId } = await withLoad(role, status);
      const loadBefore = await loadRow(loadId);

      expect((await deleteAccount(token)).statusCode).toBe(204);

      expect((await userRow(testApp.db, user.id))?.deletedAt).toBeInstanceOf(Date);
      expect(await loadRow(loadId)).toEqual(loadBefore);
    },
  );
});

describe("races (decision 4)", () => {
  it("password change first: the deletion waiting on its hash answers 403 and the account lives", async () => {
    const { user, email, token } = await account();
    const reset = await resetToken(email);
    const gate = gateNextHash();

    const pending = deleteAccount(token);
    await gate.entered;
    expect((await confirmReset(reset)).statusCode).toBe(200);
    gate.release();

    expectApiError(await pending, 403, "invalid_credentials");
    expect((await userRow(testApp.db, user.id))?.deletedAt).toBeNull();
    expect((await login(email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("deletion first: a new password whose hash ran across it answers 400 (the 500 of the trigger without the filter)", async () => {
    const { user, email, token } = await account();
    const reset = await resetToken(email);
    const gate = gateNextHash();

    const pending = confirmReset(reset);
    await gate.entered;
    expect((await deleteAccount(token)).statusCode).toBe(204);
    gate.release();

    expectApiError(await pending, 400, "invalid_token");
    expect(await userRow(testApp.db, user.id)).toMatchObject({
      email: `deleted-${user.id}@invalid`,
      passwordHash: "!",
    });
    expect(await sessionCount(user.id)).toBe(0);
  });

  it("verification: a confirmation whose token was read before the deletion answers 400", async () => {
    const { user, email, token } = await account("driver");
    const verification = await verificationToken(token, email);
    const tokens = testApp.app.get(EmailTokenService);
    const findValid = tokens.findValid.bind(tokens);
    vi.spyOn(tokens, "findValid").mockImplementationOnce(async (raw, purpose) => {
      const found = await findValid(raw, purpose);
      expect((await deleteAccount(token)).statusCode).toBe(204);
      return found;
    });

    expectApiError(await confirmVerification(verification), 400, "invalid_token");
    expect(await userRow(testApp.db, user.id)).toMatchObject({
      email: `deleted-${user.id}@invalid`,
      passwordHash: "!",
      emailVerifiedAt: null,
      passwordChangedAt: null,
    });
  });

  it("login: a login whose hash ran across the deletion answers 401 and leaves no session", async () => {
    const { user, email, token } = await account();
    const gate = gateNextHash();

    const pending = login(email);
    await gate.entered;
    expect((await deleteAccount(token)).statusCode).toBe(204);
    gate.release();

    expectApiError(await pending, 401, "invalid_credentials");
    expect(await sessionCount(user.id)).toBe(0);
  });

  it("issue after the deletion returns null and stores no token", async () => {
    const { user, token } = await account();
    expect((await deleteAccount(token)).statusCode).toBe(204);

    const tokens = testApp.app.get(EmailTokenService);
    expect(await tokens.issue(user.id, "password_reset")).toBeNull();
    expect(await tokens.issue(user.id, "email_verification")).toBeNull();
    const rows = await testApp.db
      .select({ id: emailTokens.id })
      .from(emailTokens)
      .where(eq(emailTokens.userId, user.id));
    expect(rows).toEqual([]);
  });

  it("two simultaneous deletions: one 204, the other 401", async () => {
    const { user, token } = await account();

    const results = await Promise.all([deleteAccount(token), deleteAccount(token)]);

    expect(results.map((res) => res.statusCode).sort()).toEqual([204, 401]);
    const refused = results.find((res) => res.statusCode === 401);
    if (refused) expectApiError(refused, 401, "unauthorized");
    expect((await userRow(testApp.db, user.id))?.deletedAt).toBeInstanceOf(Date);
  });

  it("uses the email read under the lock: a change during the hash gets the notice and the clears", async () => {
    const { user, email, token } = await account();
    const newEmail = uniqueEmail();
    const ip = uniqueIp();
    for (const scope of EMAIL_SCOPES) {
      await seedThrottle(testApp.db, scope, { email: newEmail, ip }, 1);
    }
    const gate = gateNextHash();

    const pending = deleteAccount(token, FIXTURE_PASSWORD, ip);
    await gate.entered;
    await testApp.db.update(users).set({ email: newEmail }).where(eq(users.id, user.id));
    gate.release();

    expect((await pending).statusCode).toBe(204);
    expect(mailsTo(testApp.app, newEmail).map((mail) => mail.subject)).toEqual([
      ACCOUNT_DELETION_SUBJECT,
    ]);
    expect(mailsTo(testApp.app, email)).toEqual([]);
    for (const scope of EMAIL_SCOPES) {
      expect(await throttleRow(testApp.db, scope, { email: newEmail, ip }), scope).toBeUndefined();
    }
  });
});

describe("failures", () => {
  it("undoes everything when the transaction fails in the middle", async () => {
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    const acc = await fullAccount();
    const before = await userRow(testApp.db, acc.user.id);
    const fksBefore = await rowsByForeignKey(acc.user.id);
    vi.spyOn(testApp.app.get(AccountDeletionService), "anonymize").mockRejectedValueOnce(
      new Error("boom"),
    );

    const res = await deleteAccount(acc.token);

    expectApiError(res, 500, "internal_error");
    expect(await userRow(testApp.db, acc.user.id)).toEqual(before);
    expect(await rowsByForeignKey(acc.user.id)).toEqual(fksBefore);
    expect((await me(acc.token)).statusCode).toBe(200);
  });

  it("answers 204 when the notice fails, logging only the context", async () => {
    const spies = spyLogs();
    const { email, token } = await account();
    // Only this recipient fails: the outbox worker (part 08) may send other mail meanwhile.
    const mailer = testApp.app.get(Mailer);
    const send = mailer.send.bind(mailer);
    vi.spyOn(mailer, "send").mockImplementation(async (message) => {
      if (message.to === email) throw new Error(`smtp refused for ${email}`);
      await send(message);
    });

    expect((await deleteAccount(token)).statusCode).toBe(204);

    const errorSpy = spies[2];
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalledOnce());
    const logged = loggedText(spies);
    expect(logged).toContain("account deletion mail failed");
    expect(logged).not.toContain(email);
  });

  it("answers 204 when a clear after the commit fails, logging without the email", async () => {
    const spies = spyLogs();
    const { user, email, token } = await account();
    vi.spyOn(testApp.app.get(ThrottleService), "clear").mockRejectedValueOnce(
      new Error(`clear failed for ${email}`),
    );

    expect((await deleteAccount(token)).statusCode).toBe(204);

    expect((await userRow(testApp.db, user.id))?.deletedAt).toBeInstanceOf(Date);
    expect(spies[2]).toHaveBeenCalledOnce();
    expect(loggedText(spies)).not.toContain(email);
    expect(mailsTo(testApp.app, email)).toHaveLength(1);
  });
});

describe("wallet balance blocks deletion (AC-27.6 and AC-27.7)", () => {
  async function driverWithAvailableCents(cents: number) {
    const shipper = await account("shipper");
    const driver = await account("driver");
    await testApp.db
      .update(users)
      .set({ emailVerifiedAt: sql`now()` })
      .where(eq(users.id, driver.user.id));
    await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update driver_wallet_entries set available_at = now() - interval '1 minute' where driver_id = ${driver.user.id}`,
      );
    });
    const key = await inject(testApp.app, {
      method: "POST",
      url: "/driver/wallet/pix-key",
      headers: { authorization: `Bearer ${driver.token}` },
      payload: {
        password: FIXTURE_PASSWORD,
        cpf: validCpf(),
        pixKeyType: "email",
        pixKey: "motorista@example.com",
      },
    });
    expect(key.statusCode).toBe(200);
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update driver_payout_profiles set pix_key_changed_at = now() - interval '25 hours' where driver_id = ${driver.user.id}`,
      );
    });
    const paidOut = RULES.DRIVER_REWARD_CENTS - cents;
    if (paidOut > 0) {
      const [paid] = await testApp.db
        .insert(withdrawals)
        .values({
          driverId: driver.user.id,
          requestId: randomUUID(),
          provider: "fake",
          amountCents: paidOut,
          feeCents: 0,
        })
        .returning({ id: withdrawals.id });
      if (!paid) throw new Error("insert returned no row");
      await testApp.db
        .update(withdrawals)
        .set({ status: "paid", settledAt: sql`now()` })
        .where(eq(withdrawals.id, paid.id));
    }
    return { ...driver, id: driver.user.id };
  }

  it("AC-27.6 blocks with wallet_balance, then deletes after the closing withdrawal with no forfeit", async () => {
    const driver = await driverWithAvailableCents(300);

    const refused = await deleteAccount(driver.token);
    expect(expectApiError(refused, 409, "wallet_balance")).toEqual({
      code: "wallet_balance",
      availableCents: 300,
      pendingCents: 0,
      releasesAt: null,
    });
    expect((await me(driver.token)).statusCode).toBe(200);

    const closing = await inject(testApp.app, {
      method: "POST",
      url: "/driver/wallet/withdrawals",
      headers: { authorization: `Bearer ${driver.token}` },
      payload: {
        requestId: randomUUID(),
        amountCents: 300,
        feeCents: 0,
        purpose: "account_closing",
      },
    });
    expect(closing.statusCode).toBe(200);

    expect((await deleteAccount(driver.token)).statusCode).toBe(204);
    const entries = await testApp.db
      .select()
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.driverId, driver.user.id));
    expect(entries.some((entry) => entry.kind === "account_deleted_forfeit")).toBe(false);
    expect(entries.reduce((sum, entry) => sum + entry.amountCents, 0)).toBe(0);
  });

  it("AC-27.7 reports pendingCents and releasesAt for a reward still in the safety period", async () => {
    const shipper = await account("shipper");
    const driver = await account("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    // A reward from a load completed two days ago: available five days from now.
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update loads set closed_at = now() - interval '2 days' where id = ${loadId}`,
      );
      await tx.execute(
        sql`update driver_wallet_entries set available_at = now() + interval '5 days' where load_id = ${loadId}`,
      );
    });
    const [reward] = await testApp.db
      .select({ availableAt: driverWalletEntries.availableAt })
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.loadId, loadId));
    if (!reward) throw new Error("reward entry missing");

    const refused = await deleteAccount(driver.token);

    expect(expectApiError(refused, 409, "wallet_balance")).toEqual({
      code: "wallet_balance",
      availableCents: 0,
      pendingCents: RULES.DRIVER_REWARD_CENTS,
      releasesAt: reward.availableAt.toISOString(),
    });
  });
});

describe("SessionService.find (defense in depth)", () => {
  it("refuses a session that survived an anonymization", async () => {
    const { user, token } = await account();
    const service = testApp.app.get(AccountDeletionService);

    await testApp.db.transaction((tx) => service.anonymize(tx, user.id));

    expect(await sessionCount(user.id)).toBe(1);
    expectApiError(await me(token), 401, "unauthorized");
  });
});
