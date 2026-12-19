import { randomBytes } from "node:crypto";
import { Logger } from "@nestjs/common";
import { authResponseSchema } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { CapacityExceededError } from "../common/http-errors.js";
import { emailTokens, sessions, users } from "../db/schema.js";
import { assertDefaultInjectIpUnused } from "../db/test-database.js";
import { Mailer } from "../mail/mailer.js";
import {
  ANONYMIZED_USER,
  ageEmailToken,
  createUserWithSession,
  emailTokenRows,
  expectApiError,
  FIXTURE_PASSWORD,
  gateNextHash,
  inject,
  issueEmailToken,
  mailsTo,
  markAccountDeleted,
  seedThrottle,
  throttleRow,
  tokenFromMail,
  uniqueEmail,
  uniqueIp,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { EMAIL_TOKEN_TTL_MINUTES, THROTTLE_RULES } from "./auth.constants.js";
import { hashLimiter } from "./password.js";
import { PASSWORD_RESET_SUBJECT } from "./password-reset.mail.js";
import { PasswordResetService } from "./password-reset.service.js";
import { SessionService } from "./session.service.js";
import { hashSessionToken } from "./session-token.js";
import { ThrottleService } from "./throttle.service.js";

/**
 * Password recovery over HTTP (plan 0005). Every request to these routes and to the login goes
 * through `inject` (unique client IP); every check filters by the test's own email or user.
 * The races use a gate on the next password hash (`gateNextHash`), never timing.
 */

const OLD_PASSWORD = FIXTURE_PASSWORD;
const NEW_PASSWORD = "a brand new password";
const TTL_SECONDS = EMAIL_TOKEN_TTL_MINUTES.password_reset * 60;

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

/** An account with the fixture password and one session. */
function account() {
  return createUserWithSession(testApp.app, { role: "driver" });
}

function requestReset(email: string, remoteAddress?: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/password-reset/request",
    payload: { email },
    remoteAddress,
  });
}

function confirm(token: string, password = NEW_PASSWORD, remoteAddress?: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/password-reset/confirm",
    payload: { token, password },
    remoteAddress,
  });
}

function login(email: string, password: string, remoteAddress?: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/login",
    payload: { email, password },
    remoteAddress,
  });
}

function me(token: string) {
  return testApp.app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { authorization: `Bearer ${token}` },
  });
}

function tokenOf(res: { body: string }): string {
  return authResponseSchema.parse(JSON.parse(res.body)).token;
}

/** Asks for a link and returns the token of the newest email to `email`. */
async function requestToken(email: string): Promise<string> {
  expect((await requestReset(email)).statusCode).toBe(202);
  const mails = mailsTo(testApp.app, email);
  const last = mails.at(-1);
  if (!last) throw new Error("no email sent");
  return tokenFromMail(last);
}

async function sessionHashes(userId: string): Promise<string[]> {
  const rows = await testApp.db
    .select({ tokenHash: sessions.tokenHash })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  return rows.map((row) => row.tokenHash).sort();
}

/** The timestamps of the change, as text (keeps the microseconds), and how long ago it happened. */
async function userState(userId: string) {
  const [row] = await testApp.db
    .select({
      emailVerifiedAt: sql<string | null>`${users.emailVerifiedAt}::text`,
      passwordChangedAt: sql<string | null>`${users.passwordChangedAt}::text`,
      changedSecondsAgo: sql<
        number | null
      >`extract(epoch from now() - ${users.passwordChangedAt})::float8`,
    })
    .from(users)
    .where(eq(users.id, userId));
  return row;
}

function expectNoStore(res: { headers: Record<string, unknown> }) {
  expect(res.headers["cache-control"]).toBe("no-store");
}

describe("POST /auth/password-reset/request", () => {
  it("answers 202 with no body and sends exactly one email with the link", async () => {
    const { user, email } = await account();

    const res = await requestReset(email);

    expect(res.statusCode).toBe(202);
    expect(res.body).toBe("");
    expectNoStore(res);
    const mails = mailsTo(testApp.app, email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toBe(PASSWORD_RESET_SUBJECT);
    expect(mails[0]?.text).toMatch(
      /\nhttp:\/\/localhost:8081\/reset-password#token=[A-Za-z0-9_-]{43}\n/,
    );
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toHaveLength(1);
  });

  it("answers the same for an email without an account, and sends nothing", async () => {
    const { email: existing } = await account();
    const email = uniqueEmail();

    const known = await requestReset(existing);
    const unknown = await requestReset(email);

    expect(unknown.statusCode).toBe(known.statusCode);
    expect(unknown.body).toBe(known.body);
    expect(unknown.headers["cache-control"]).toBe(known.headers["cache-control"]);
    expect(unknown.headers["content-type"]).toBe(known.headers["content-type"]);
    expect(unknown.headers["content-length"]).toBe(known.headers["content-length"]);
    expect(mailsTo(testApp.app, email)).toEqual([]);
    const rows = await testApp.db
      .select({ id: emailTokens.id })
      .from(emailTokens)
      .innerJoin(users, eq(users.id, emailTokens.userId))
      .where(eq(users.email, email));
    expect(rows).toEqual([]);
  });

  it("normalizes the email: finds the account and counts in the same bucket", async () => {
    const { email } = await account();
    const variant = ` ${email.replace("test-", "Test-").toUpperCase()} `;

    expect((await requestReset(variant)).statusCode).toBe(202);

    expect(mailsTo(testApp.app, email)).toHaveLength(1);
    expect((await throttleRow(testApp.db, "reset_request_email", { email }))?.attempts).toBe(1);
  });

  it.each([
    ["with an account", true],
    ["without an account", false],
  ])("refuses the 4th request for one email %s, from any IP (rule 11)", async (_label, exists) => {
    const email = exists ? (await account()).email : uniqueEmail();
    for (let i = 0; i < THROTTLE_RULES.reset_request_email.limit; i += 1) {
      expect((await requestReset(email)).statusCode).toBe(202);
    }
    const ip = uniqueIp();

    const res = await requestReset(email, ip);

    expectApiError(res, 429, "too_many_attempts");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(mailsTo(testApp.app, email)).toHaveLength(exists ? 3 : 0);
    expect(await throttleRow(testApp.db, "reset_request_ip", { ip })).toBeUndefined();
  });

  it("refuses an IP past its limit before touching the email counter", async () => {
    const { email } = await account();
    const ip = uniqueIp();
    await seedThrottle(
      testApp.db,
      "reset_request_ip",
      { ip },
      THROTTLE_RULES.reset_request_ip.limit,
    );

    const res = await requestReset(email, ip);

    expectApiError(res, 429, "too_many_attempts");
    expect(await throttleRow(testApp.db, "reset_request_email", { email })).toBeUndefined();
    expect(mailsTo(testApp.app, email)).toEqual([]);
  });

  it("answers 400 invalid_body for an invalid email without taking an attempt", async () => {
    const ip = uniqueIp();

    const res = await requestReset("not an email", ip);

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["email"],
    });
    expect(await throttleRow(testApp.db, "reset_request_ip", { ip })).toBeUndefined();
  });

  it("answers 202 when the send fails, and logs the error without the email", async () => {
    const { email } = await account();
    // Only this recipient fails: the outbox worker (part 08) may send other mail meanwhile.
    const mailer = testApp.app.get(Mailer);
    const send = mailer.send.bind(mailer);
    vi.spyOn(mailer, "send").mockImplementation(async (message) => {
      if (message.to === email) throw new Error(`smtp refused for ${email}`);
      await send(message);
    });
    const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});

    const res = await requestReset(email);

    expect(res.statusCode).toBe(202);
    expect(res.body).toBe("");
    await vi.waitFor(() => expect(errorSpy).toHaveBeenCalledOnce());
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(email);
  });

  it("replaces an expired token at the next request", async () => {
    const { user, email } = await account();
    const expired = await requestToken(email);
    await ageEmailToken(testApp.db, hashSessionToken(expired), { expiresInMinutes: -1 });

    const fresh = await requestToken(email);

    const rows = await emailTokenRows(testApp.db, user.id, "password_reset");
    expect(rows.map((row) => row.tokenHash)).toEqual([hashSessionToken(fresh)]);
    expect(rows[0]?.expiresInSeconds).toBeGreaterThanOrEqual(TTL_SECONDS - 5);
    expect(rows[0]?.expiresInSeconds).toBeLessThanOrEqual(TTL_SECONDS);
    expect((await confirm(fresh)).statusCode).toBe(200);
  });
});

describe("deleted account (plan 0008)", () => {
  it("answers 202 for the old email and sends nothing", async () => {
    const { user, email } = await account();
    await markAccountDeleted(testApp.db, user.id);

    const res = await requestReset(email);

    expect(res.statusCode).toBe(202);
    expect(res.body).toBe("");
    expect(mailsTo(testApp.app, email)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual([]);
  });

  it("never finds the account by its deleted-<id>@invalid address", async () => {
    const { user } = await account();
    await markAccountDeleted(testApp.db, user.id);
    const deletedEmail = `deleted-${user.id}@invalid`;

    // `.invalid` has no dot after the at sign: the pipe refuses it before the service.
    expectApiError(await requestReset(deletedEmail), 400, "invalid_body");
    await testApp.app.get(PasswordResetService).request({ email: deletedEmail }, uniqueIp());

    expect(mailsTo(testApp.app, deletedEmail)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual([]);
  });

  it("sendResetLink sends nothing for an account deleted after it was read", async () => {
    const { user, email } = await account();
    await markAccountDeleted(testApp.db, user.id);

    await testApp.app.get(PasswordResetService).sendResetLink({ id: user.id, email });

    expect(mailsTo(testApp.app, email)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual([]);
  });

  it("refuses with 400 (not the 500 of users_deleted_final) a link whose account is deleted during its hash", async () => {
    const { user, email } = await account();
    const token = await requestToken(email);
    // Only the user row: the token stays, so only the filter of the UPDATE can refuse it.
    const gate = gateNextHash();

    const pending = confirm(token);
    await gate.entered;
    await testApp.db.update(users).set(ANONYMIZED_USER).where(eq(users.id, user.id));
    gate.release();

    expectApiError(await pending, 400, "invalid_token");
    expect(await sessionHashes(user.id)).toHaveLength(1);
  });
});

describe("POST /auth/password-reset/confirm", () => {
  it("changes the password, revokes every session and returns a new one", async () => {
    const { user, email, token: firstSession } = await account();
    const secondSession = tokenOf(await login(email, OLD_PASSWORD));
    const token = await requestToken(email);

    const res = await confirm(token);

    expect(res.statusCode).toBe(200);
    expectNoStore(res);
    const body = authResponseSchema.parse(JSON.parse(res.body));
    expect(body.user).toEqual({
      id: user.id,
      name: null,
      email,
      role: "driver",
      emailVerified: true,
      notifyByEmail: true,
    });
    expect((await me(firstSession)).statusCode).toBe(401);
    expect((await me(secondSession)).statusCode).toBe(401);
    expect((await me(body.token)).statusCode).toBe(200);
    expect(await sessionHashes(user.id)).toEqual([hashSessionToken(body.token)]);
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual([]);
    const state = await userState(user.id);
    expect(state?.passwordChangedAt).not.toBeNull();
    expect(state?.changedSecondsAgo).toBeGreaterThanOrEqual(0);
    expect(state?.changedSecondsAgo).toBeLessThan(5);

    expectApiError(await login(email, OLD_PASSWORD), 401, "invalid_credentials");
    expect((await login(email, NEW_PASSWORD)).statusCode).toBe(200);
  });

  it("keeps an email_verified_at that was already set", async () => {
    const { user, email } = await account();
    await testApp.db
      .update(users)
      .set({ emailVerifiedAt: sql`now() - interval '1 day'` })
      .where(eq(users.id, user.id));
    const before = (await userState(user.id))?.emailVerifiedAt;
    const token = await requestToken(email);

    expect((await confirm(token)).statusCode).toBe(200);

    expect(before).not.toBeNull();
    expect((await userState(user.id))?.emailVerifiedAt).toBe(before);
  });

  it("asking again does not kill the earlier link; using one kills the others", async () => {
    const { email } = await account();
    const first = await requestToken(email);
    const second = await requestToken(email);

    expect((await confirm(first)).statusCode).toBe(200);

    expectApiError(await confirm(second), 400, "invalid_token");
  });

  it("refuses a used token and an expired one", async () => {
    const used = await account();
    const usedToken = await requestToken(used.email);
    expect((await confirm(usedToken)).statusCode).toBe(200);
    expectApiError(await confirm(usedToken, "yet another password"), 400, "invalid_token");

    const expired = await account();
    const expiredToken = await requestToken(expired.email);
    await ageEmailToken(testApp.db, hashSessionToken(expiredToken), { expiresInMinutes: -1 });
    expectApiError(await confirm(expiredToken), 400, "invalid_token");
    expect((await login(expired.email, OLD_PASSWORD)).statusCode).toBe(200);
  });

  it("refuses an email verification token", async () => {
    const { user } = await account();
    const token = await issueEmailToken(testApp.app, user.id, "email_verification");

    expectApiError(await confirm(token), 400, "invalid_token");
  });

  it("answers 400 invalid_body for a malformed token or a short password, keeping the token", async () => {
    const { email } = await account();
    const token = await requestToken(email);

    expect(expectApiError(await confirm(token.slice(1)), 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["token"],
    });
    expect(expectApiError(await confirm(token, "x".repeat(7)), 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["password"],
    });
    expect((await confirm(token)).statusCode).toBe(200);
  });

  it("AC-03.7 refuses a new password of 9 characters, keeping the token", async () => {
    const { email } = await account();
    const token = await requestToken(email);

    expect(expectApiError(await confirm(token, "123456789"), 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["password"],
    });
    expect((await confirm(token)).statusCode).toBe(200);
  });

  it("refuses an unknown well-formed token without computing a hash", async () => {
    const run = vi.spyOn(hashLimiter, "run");

    const res = await confirm(randomBytes(32).toString("base64url"));

    expectApiError(res, 400, "invalid_token");
    expect(run).not.toHaveBeenCalled();
  });

  it("answers 503 with Retry-After: 1 and keeps the token and the sessions", async () => {
    const { user, email } = await account();
    const token = await requestToken(email);
    const tokensBefore = await emailTokenRows(testApp.db, user.id, "password_reset");
    const sessionsBefore = await sessionHashes(user.id);
    vi.spyOn(hashLimiter, "run").mockRejectedValueOnce(new CapacityExceededError());

    const res = await confirm(token);

    expectApiError(res, 503, "service_unavailable");
    expect(res.headers["retry-after"]).toBe("1");
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual(tokensBefore);
    expect(await sessionHashes(user.id)).toEqual(sessionsBefore);
    expect((await confirm(token)).statusCode).toBe(200);
  });

  it("undoes everything when the transaction fails in the middle", async () => {
    const { user, email, token: firstSession } = await account();
    const secondSession = tokenOf(await login(email, OLD_PASSWORD));
    const token = await requestToken(email);
    const tokensBefore = await emailTokenRows(testApp.db, user.id, "password_reset");
    const stateBefore = await userState(user.id);
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    vi.spyOn(testApp.app.get(SessionService), "create").mockRejectedValueOnce(new Error("boom"));

    expectApiError(await confirm(token), 500, "internal_error");

    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual(tokensBefore);
    expect((await me(firstSession)).statusCode).toBe(200);
    expect((await me(secondSession)).statusCode).toBe(200);
    expect(await userState(user.id)).toEqual(stateBefore);
    expect((await login(email, OLD_PASSWORD)).statusCode).toBe(200);
    expect((await confirm(token)).statusCode).toBe(200);
  });

  it("returns the session even when clearing the login locks fails", async () => {
    const { email } = await account();
    const token = await requestToken(email);
    vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    vi.spyOn(testApp.app.get(ThrottleService), "clear").mockRejectedValueOnce(new Error("boom"));

    const res = await confirm(token);

    expect(res.statusCode).toBe(200);
    expect((await me(tokenOf(res))).statusCode).toBe(200);
  });

  it("unlocks the login: enters through the link even with the email counters full", async () => {
    const { email } = await account();
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "login_email", { email }, THROTTLE_RULES.login_email.limit);
    await seedThrottle(
      testApp.db,
      "login_email_ip",
      { email, ip },
      THROTTLE_RULES.login_email_ip.limit,
    );
    expectApiError(await login(email, OLD_PASSWORD, ip), 429, "too_many_attempts");
    const token = await requestToken(email);

    const res = await confirm(token, NEW_PASSWORD, ip);

    expect(res.statusCode).toBe(200);
    expect((await me(tokenOf(res))).statusCode).toBe(200);
    expect(await throttleRow(testApp.db, "login_email", { email })).toBeUndefined();
    expect(await throttleRow(testApp.db, "login_email_ip", { email, ip })).toBeUndefined();
    expect((await login(email, NEW_PASSWORD, ip)).statusCode).toBe(200);
  });
});

describe("reset_confirm_ip: only invalid tokens count", () => {
  const LIMIT = THROTTLE_RULES.reset_confirm_ip.limit;

  it("refuses an invalid token past the limit without a hash, yet a valid one goes through", async () => {
    const { email } = await account();
    const token = await requestToken(email);
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "reset_confirm_ip", { ip }, LIMIT);
    const run = vi.spyOn(hashLimiter, "run");

    const res = await confirm(randomBytes(32).toString("base64url"), NEW_PASSWORD, ip);

    expectApiError(res, 429, "too_many_attempts");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(run).not.toHaveBeenCalled();
    expect((await confirm(token, NEW_PASSWORD, ip)).statusCode).toBe(200);
    expect((await throttleRow(testApp.db, "reset_confirm_ip", { ip }))?.attempts).toBe(LIMIT + 1);
  });

  it("does not count a valid token, nor its 503; counts a 400", async () => {
    const { email } = await account();
    const token = await requestToken(email);
    const ip = uniqueIp();
    vi.spyOn(hashLimiter, "run").mockRejectedValueOnce(new CapacityExceededError());

    expectApiError(await confirm(token, NEW_PASSWORD, ip), 503, "service_unavailable");
    expect(await throttleRow(testApp.db, "reset_confirm_ip", { ip })).toBeUndefined();

    expect((await confirm(token, NEW_PASSWORD, ip)).statusCode).toBe(200);
    expect(await throttleRow(testApp.db, "reset_confirm_ip", { ip })).toBeUndefined();

    expectApiError(await confirm(token, NEW_PASSWORD, ip), 400, "invalid_token");
    expect((await throttleRow(testApp.db, "reset_confirm_ip", { ip }))?.attempts).toBe(1);
  });

  it("counts the loser of a race on the same token", async () => {
    const { email } = await account();
    const token = await requestToken(email);
    const ip = uniqueIp();

    const results = await Promise.all([
      confirm(token, "password one", ip),
      confirm(token, "password two", ip),
    ]);

    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 400]);
    expect((await throttleRow(testApp.db, "reset_confirm_ip", { ip }))?.attempts).toBe(1);
  });
});

describe("races", () => {
  it("lets one of two simultaneous uses of the same token through", async () => {
    const { user, email } = await account();
    const token = await requestToken(email);

    const results = await Promise.all([
      confirm(token, "password one"),
      confirm(token, "password two"),
    ]);

    const statuses = results.map((res) => res.statusCode).sort();
    expect(statuses).toEqual([200, 400]);
    const refused = results.find((res) => res.statusCode === 400);
    if (refused) expectApiError(refused, 400, "invalid_token");
    expect(await sessionHashes(user.id)).toHaveLength(1);
  });

  it("refuses a token of the same account used by another change during its hash", async () => {
    const { user, email } = await account();
    const tokenA = await requestToken(email);
    const tokenB = await requestToken(email);
    const gate = gateNextHash();

    const pendingA = confirm(tokenA, "password of A");
    await gate.entered;
    const resB = await confirm(tokenB, "password of B");
    gate.release();
    const resA = await pendingA;

    expect(resB.statusCode).toBe(200);
    expectApiError(resA, 400, "invalid_token");
    expect(await sessionHashes(user.id)).toEqual([hashSessionToken(tokenOf(resB))]);
    expectApiError(await login(email, "password of A"), 401, "invalid_credentials");
    expect((await login(email, "password of B")).statusCode).toBe(200);
  });

  it("refuses a token that expires during its hash, changing nothing", async () => {
    const { user, email, token: session } = await account();
    const token = await requestToken(email);
    const gate = gateNextHash();

    const pending = confirm(token);
    await gate.entered;
    await ageEmailToken(testApp.db, hashSessionToken(token), { expiresInMinutes: -1 });
    gate.release();

    expectApiError(await pending, 400, "invalid_token");
    expect(await sessionHashes(user.id)).toEqual([hashSessionToken(session)]);
    expect((await me(session)).statusCode).toBe(200);
    expect((await login(email, OLD_PASSWORD)).statusCode).toBe(200);
  });

  it("refuses a login with the old password whose hash ran across the change", async () => {
    const { user, email } = await account();
    const token = await requestToken(email);
    const gate = gateNextHash();

    const pendingLogin = login(email, OLD_PASSWORD);
    await gate.entered;
    const changed = await confirm(token);
    gate.release();

    expect(changed.statusCode).toBe(200);
    expectApiError(await pendingLogin, 401, "invalid_credentials");
    expect(await sessionHashes(user.id)).toEqual([hashSessionToken(tokenOf(changed))]);
  });
});
