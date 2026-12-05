import { randomBytes } from "node:crypto";
import { Logger } from "@nestjs/common";
import { meResponseSchema } from "@rastreio/shared";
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
import { sessions, users } from "../db/schema.js";
import { assertDefaultInjectIpUnused } from "../db/test-database.js";
import {
  ANONYMIZED_USER,
  ageEmailToken,
  createUserWithSession,
  emailTokenRows,
  expectApiError,
  inject,
  issueEmailToken,
  mailsTo,
  markAccountDeleted,
  seedThrottle,
  throttleRow,
  tokenFromMail,
  uniqueIp,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { EMAIL_TOKEN_TTL_MINUTES, THROTTLE_RULES, VERIFY_EMAIL_PATH } from "./auth.constants.js";
import { EmailTokenService } from "./email-token.service.js";
import { EMAIL_VERIFICATION_SUBJECT } from "./email-verification.mail.js";
import { EmailVerificationService } from "./email-verification.service.js";
import { hashSessionToken } from "./session-token.js";

/**
 * Email verification over HTTP (plan 0006). Every request to the throttled routes goes through
 * `inject` (unique client IP); every check filters by the test's own email, user or IP.
 */

const TTL_SECONDS = EMAIL_TOKEN_TTL_MINUTES.email_verification * 60;
const CONFIRM_LIMIT = THROTTLE_RULES.verify_confirm_ip.limit;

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

function driver() {
  return createUserWithSession(testApp.app, { role: "driver" });
}

function requestVerification(session: string, remoteAddress?: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/email-verification/request",
    headers: { authorization: `Bearer ${session}` },
    remoteAddress,
  });
}

function confirm(token: string, options: { ip?: string; session?: string } = {}) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/email-verification/confirm",
    payload: { token },
    remoteAddress: options.ip,
    headers: options.session === undefined ? {} : { authorization: `Bearer ${options.session}` },
  });
}

async function me(session: string) {
  const res = await testApp.app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { authorization: `Bearer ${session}` },
  });
  expect(res.statusCode).toBe(200);
  return meResponseSchema.parse(JSON.parse(res.body)).user;
}

/** Asks for a link and returns the token of the newest email to `email`. */
async function requestToken(session: string, email: string): Promise<string> {
  expect((await requestVerification(session)).statusCode).toBe(202);
  const last = mailsTo(testApp.app, email).at(-1);
  if (!last) throw new Error("no email sent");
  return tokenFromMail(last, VERIFY_EMAIL_PATH);
}

/** `email_verified_at` as text (keeps the microseconds). */
async function verifiedAt(userId: string): Promise<string | null | undefined> {
  const [row] = await testApp.db
    .select({ value: sql<string | null>`${users.emailVerifiedAt}::text` })
    .from(users)
    .where(eq(users.id, userId));
  return row?.value;
}

async function sessionHashes(userId: string): Promise<string[]> {
  const rows = await testApp.db
    .select({ tokenHash: sessions.tokenHash })
    .from(sessions)
    .where(eq(sessions.userId, userId));
  return rows.map((row) => row.tokenHash).sort();
}

function wellFormedUnknownToken(): string {
  return randomBytes(32).toString("base64url");
}

describe("POST /auth/email-verification/request", () => {
  it("answers 202 with no body and sends exactly one email with the link, role and date", async () => {
    const { user, email, token: session } = await driver();

    const res = await requestVerification(session);

    expect(res.statusCode).toBe(202);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");
    const mails = mailsTo(testApp.app, email);
    expect(mails).toHaveLength(1);
    const [mail] = mails;
    if (!mail) throw new Error("no email sent");
    expect(mail.subject).toBe(EMAIL_VERIFICATION_SUBJECT);
    expect(mail.text).toMatch(/\nhttp:\/\/localhost:8081\/verify-email#token=[A-Za-z0-9_-]{43}\n/);
    const signupDate = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
    }).format(user.createdAt);
    expect(signupDate).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(mail.text).toContain(
      `Uma conta de motorista foi criada no Rastreio Fácil com este e-mail em ${signupDate}.`,
    );
    expect(mail.text).toContain("não confirme");
    expect(mail.text).toContain(`${EMAIL_TOKEN_TTL_MINUTES.email_verification / 60} horas`);

    const token = tokenFromMail(mail, VERIFY_EMAIL_PATH);
    const rows = await emailTokenRows(testApp.db, user.id, "email_verification");
    expect(rows.map((row) => row.tokenHash)).toEqual([hashSessionToken(token)]);
    expect(rows[0]?.expiresInSeconds).toBeGreaterThanOrEqual(TTL_SECONDS - 5);
    expect(rows[0]?.expiresInSeconds).toBeLessThanOrEqual(TTL_SECONDS);
  });

  it("answers 202 to an account already verified, sending nothing and counting nothing", async () => {
    const { user, email, token: session } = await driver();
    await testApp.db
      .update(users)
      .set({ emailVerifiedAt: sql`now()` })
      .where(eq(users.id, user.id));

    const res = await requestVerification(session);

    expect(res.statusCode).toBe(202);
    expect(res.body).toBe("");
    expect(mailsTo(testApp.app, email)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toEqual([]);
    expect(await throttleRow(testApp.db, "verify_request_email", { email })).toBeUndefined();
  });

  it("refuses a shipper with 403, sending nothing and counting nothing (rule 4.5)", async () => {
    const {
      user,
      email,
      token: session,
    } = await createUserWithSession(testApp.app, {
      role: "shipper",
    });

    expectApiError(await requestVerification(session), 403, "forbidden");

    expect(mailsTo(testApp.app, email)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toEqual([]);
    expect(await throttleRow(testApp.db, "verify_request_email", { email })).toBeUndefined();
  });

  it("refuses the 4th request in an hour for the session's email (rule 11)", async () => {
    const { user, email, token: session } = await driver();
    for (let i = 0; i < THROTTLE_RULES.verify_request_email.limit; i += 1) {
      expect((await requestVerification(session)).statusCode).toBe(202);
    }
    const issue = vi.spyOn(testApp.app.get(EmailTokenService), "issue");

    const res = await requestVerification(session);

    expectApiError(res, 429, "too_many_attempts");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(issue).not.toHaveBeenCalled();
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toHaveLength(3);
    expect(mailsTo(testApp.app, email)).toHaveLength(3);
    expect((await throttleRow(testApp.db, "verify_request_email", { email }))?.attempts).toBe(
      THROTTLE_RULES.verify_request_email.limit + 1,
    );
  });

  it("asking again does not kill the earlier link; using one kills the other", async () => {
    const { user, email, token: session } = await driver();
    const first = await requestToken(session, email);
    const second = await requestToken(session, email);
    const tokens = testApp.app.get(EmailTokenService);
    expect(await tokens.findValid(first, "email_verification")).toBe(user.id);
    expect(await tokens.findValid(second, "email_verification")).toBe(user.id);

    expect((await confirm(second)).statusCode).toBe(204);

    expectApiError(await confirm(first), 400, "invalid_token");
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toEqual([]);
  });
});

describe("POST /auth/email-verification/confirm", () => {
  it("answers 204 and verifies the account, leaving sessions and reset tokens alone", async () => {
    const { user, email, token: session } = await driver();
    const resetToken = await issueEmailToken(testApp.app, user.id, "password_reset");
    const token = await requestToken(session, email);
    const sessionsBefore = await sessionHashes(user.id);
    expect((await me(session)).emailVerified).toBe(false);
    const ip = uniqueIp();

    const res = await confirm(token, { ip });

    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect((await me(session)).emailVerified).toBe(true);
    expect(await verifiedAt(user.id)).not.toBeNull();
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toEqual([]);
    expect(await sessionHashes(user.id)).toEqual(sessionsBefore);
    expect(
      (await emailTokenRows(testApp.db, user.id, "password_reset")).map((row) => row.tokenHash),
    ).toEqual([hashSessionToken(resetToken)]);
    expect(await throttleRow(testApp.db, "verify_confirm_ip", { ip })).toBeUndefined();
  });

  it("keeps the first email_verified_at of an account already verified", async () => {
    const { user } = await driver();
    await testApp.db
      .update(users)
      .set({ emailVerifiedAt: sql`now() - interval '1 day'` })
      .where(eq(users.id, user.id));
    const before = await verifiedAt(user.id);
    const token = await issueEmailToken(testApp.app, user.id, "email_verification");

    expect((await confirm(token)).statusCode).toBe(204);

    expect(before).not.toBeNull();
    expect(await verifiedAt(user.id)).toBe(before);
  });

  it("accepted race: a link sent after the verification confirms with 204 and changes nothing", async () => {
    const { user, email, token: session } = await driver();
    expect((await confirm(await requestToken(session, email))).statusCode).toBe(204);
    const before = await verifiedAt(user.id);
    await testApp.app.get(EmailVerificationService).sendVerificationLink(user.id);
    const late = mailsTo(testApp.app, email).at(-1);
    if (!late) throw new Error("no email sent");

    expect((await confirm(tokenFromMail(late, VERIFY_EMAIL_PATH))).statusCode).toBe(204);

    expect(before).not.toBeNull();
    expect(await verifiedAt(user.id)).toBe(before);
  });

  it("refuses a used, expired, unknown or password reset token, counting each one", async () => {
    const used = await driver();
    const usedToken = await requestToken(used.token, used.email);
    expect((await confirm(usedToken)).statusCode).toBe(204);
    const expired = await driver();
    const expiredToken = await requestToken(expired.token, expired.email);
    await ageEmailToken(testApp.db, hashSessionToken(expiredToken), { expiresInMinutes: -1 });
    const reset = await driver();
    const resetToken = await issueEmailToken(testApp.app, reset.user.id, "password_reset");
    const ip = uniqueIp();

    const refused = [usedToken, expiredToken, wellFormedUnknownToken(), resetToken];
    for (const [index, token] of refused.entries()) {
      expectApiError(await confirm(token, { ip }), 400, "invalid_token");
      expect((await throttleRow(testApp.db, "verify_confirm_ip", { ip }))?.attempts).toBe(
        index + 1,
      );
    }
    expect(await verifiedAt(expired.user.id)).toBeNull();
    expect(await verifiedAt(reset.user.id)).toBeNull();
  });

  it("answers 400 invalid_body for a token of 42 characters without taking an attempt", async () => {
    const ip = uniqueIp();

    const res = await confirm("a".repeat(42), { ip });

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["token"],
    });
    expect(await throttleRow(testApp.db, "verify_confirm_ip", { ip })).toBeUndefined();
  });

  it("lets one of two simultaneous uses of the same token through; the loser counts", async () => {
    const { email, token: session } = await driver();
    const token = await requestToken(session, email);
    const ip = uniqueIp();

    const results = await Promise.all([confirm(token, { ip }), confirm(token, { ip })]);

    expect(results.map((res) => res.statusCode).sort()).toEqual([204, 400]);
    const refused = results.find((res) => res.statusCode === 400);
    if (refused) expectApiError(refused, 400, "invalid_token");
    expect((await throttleRow(testApp.db, "verify_confirm_ip", { ip }))?.attempts).toBe(1);
  });

  it("verifies the account of the token, also with the session of another account", async () => {
    const owner = await driver();
    const other = await driver();
    const token = await requestToken(owner.token, owner.email);

    expect((await confirm(token, { session: other.token })).statusCode).toBe(204);

    expect((await me(owner.token)).emailVerified).toBe(true);
    expect((await me(other.token)).emailVerified).toBe(false);
  });
});

describe("deleted account (plan 0008)", () => {
  it("sendVerificationLink returns without throwing or sending for a deleted account", async () => {
    const { user, email } = await driver();
    await markAccountDeleted(testApp.db, user.id);

    await expect(
      testApp.app.get(EmailVerificationService).sendVerificationLink(user.id),
    ).resolves.toBeUndefined();

    expect(mailsTo(testApp.app, email)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toEqual([]);
  });

  it("sendVerificationLink sends nothing when the account is deleted before issue", async () => {
    const { user, email } = await driver();
    const tokens = testApp.app.get(EmailTokenService);
    const original = tokens.issue.bind(tokens);
    vi.spyOn(tokens, "issue").mockImplementationOnce(async (userId, purpose) => {
      await markAccountDeleted(testApp.db, user.id);
      return original(userId, purpose);
    });

    await testApp.app.get(EmailVerificationService).sendVerificationLink(user.id);

    expect(mailsTo(testApp.app, email)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toEqual([]);
  });

  it("refuses with 400 (not the 500 of users_deleted_final) a link whose account is deleted meanwhile", async () => {
    const { user, email, token: session } = await driver();
    const token = await requestToken(session, email);
    const tokens = testApp.app.get(EmailTokenService);
    const original = tokens.findValid.bind(tokens);
    // Only the user row: the token stays, so only the filter of the UPDATE can refuse it.
    vi.spyOn(tokens, "findValid").mockImplementationOnce(async (raw, purpose) => {
      const found = await original(raw, purpose);
      await testApp.db.update(users).set(ANONYMIZED_USER).where(eq(users.id, user.id));
      return found;
    });

    expectApiError(await confirm(token), 400, "invalid_token");
    expect(await verifiedAt(user.id)).toBeNull();
  });
});

describe("verify_confirm_ip: only invalid tokens count", () => {
  it("refuses an invalid token past the limit, yet a valid one from the same IP confirms", async () => {
    const { user, email, token: session } = await driver();
    const token = await requestToken(session, email);
    const rowsBefore = await emailTokenRows(testApp.db, user.id, "email_verification");
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "verify_confirm_ip", { ip }, CONFIRM_LIMIT);

    const res = await confirm(wellFormedUnknownToken(), { ip });

    expectApiError(res, 429, "too_many_attempts");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    expect(await verifiedAt(user.id)).toBeNull();
    expect(await emailTokenRows(testApp.db, user.id, "email_verification")).toEqual(rowsBefore);

    expect((await confirm(token, { ip })).statusCode).toBe(204);
    expect(await verifiedAt(user.id)).not.toBeNull();
    // The 429 left the counter at limit + 1 (`least`); the valid token did not add to it.
    expect((await throttleRow(testApp.db, "verify_confirm_ip", { ip }))?.attempts).toBe(
      CONFIRM_LIMIT + 1,
    );
  });

  it("does not touch the attempts of a full counter when the token is valid", async () => {
    const { email, token: session } = await driver();
    const token = await requestToken(session, email);
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "verify_confirm_ip", { ip }, CONFIRM_LIMIT);

    expect((await confirm(token, { ip })).statusCode).toBe(204);

    expect((await throttleRow(testApp.db, "verify_confirm_ip", { ip }))?.attempts).toBe(
      CONFIRM_LIMIT,
    );
  });

  it("keeps the scopes apart: a full verify_confirm_ip does not block the new password", async () => {
    const { email } = await driver();
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "verify_confirm_ip", { ip }, CONFIRM_LIMIT);
    expect(
      (
        await inject(testApp.app, {
          method: "POST",
          url: "/auth/password-reset/request",
          payload: { email },
        })
      ).statusCode,
    ).toBe(202);
    const last = mailsTo(testApp.app, email).at(-1);
    if (!last) throw new Error("no email sent");
    const resetToken = tokenFromMail(last);

    expectApiError(await confirm(wellFormedUnknownToken(), { ip }), 429, "too_many_attempts");
    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/password-reset/confirm",
      payload: { token: resetToken, password: "a brand new password" },
      remoteAddress: ip,
    });

    expect(res.statusCode).toBe(200);
    expect(await throttleRow(testApp.db, "reset_confirm_ip", { ip })).toBeUndefined();
  });
});

describe("rule 13: no email or token in the logs", () => {
  it("logs neither during the request, the confirmation, a 400 and both 429s", async () => {
    const spies: MockInstance[] = (["error", "warn", "log"] as const).map((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation(() => {}),
    );
    const { email, token: session } = await driver();
    const ip = uniqueIp();

    const tokens: string[] = [];
    for (let i = 0; i < THROTTLE_RULES.verify_request_email.limit; i += 1) {
      tokens.push(await requestToken(session, email));
    }
    expectApiError(await requestVerification(session), 429, "too_many_attempts");
    const [token = ""] = tokens;
    expect((await confirm(token, { ip })).statusCode).toBe(204);
    expectApiError(await confirm(token, { ip }), 400, "invalid_token");
    await seedThrottle(testApp.db, "verify_confirm_ip", { ip }, CONFIRM_LIMIT);
    expectApiError(await confirm(token, { ip }), 429, "too_many_attempts");

    const logged = spies.flatMap((spy) => spy.mock.calls.flat().map(String)).join("\n");
    expect(logged).not.toContain(email);
    for (const issued of tokens) expect(logged).not.toContain(issued);
  });
});
