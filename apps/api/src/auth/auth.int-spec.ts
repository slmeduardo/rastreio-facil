import { UnauthorizedException } from "@nestjs/common";
import { CURRENT_TERMS_VERSION, type UserRole } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CapacityExceededError } from "../common/http-errors.js";
import { sessions, users } from "../db/schema.js";
import { assertDefaultInjectIpUnused } from "../db/test-database.js";
import {
  ageSession,
  createUserWithSession,
  expectApiError,
  inject,
  markAccountDeleted,
  rowsFor,
  seedThrottle,
  storedThrottleRow,
  throttleRow,
  uniqueEmail,
  uniqueIp,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { SESSION_MAX_AGE_DAYS, SESSION_TTL_DAYS, THROTTLE_RULES } from "./auth.constants.js";
import { AuthService } from "./auth.service.js";
import { getDummyHash, hashLimiter, hashPassword, verifyPassword } from "./password.js";
import { SessionService } from "./session.service.js";
import { hashSessionToken } from "./session-token.js";

// Wraps the real functions, so the login can be checked for the dummy-hash comparison.
vi.mock("./password.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./password.js")>();
  return { ...original, verifyPassword: vi.fn(original.verifyPassword) };
});

const PASSWORD = "a strong password";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  try {
    await assertDefaultInjectIpUnused(testApp.db);
  } finally {
    await testApp.app.close();
  }
});

beforeEach(() => {
  vi.mocked(verifyPassword).mockClear();
});

/** Throttled routes always go through `inject` (unique client IP unless `remoteAddress` is given). */
function signup(body: Record<string, unknown>, remoteAddress?: string) {
  return inject(testApp.app, { method: "POST", url: "/auth/signup", payload: body, remoteAddress });
}

function signupBody(email: string, role: UserRole = "driver", name = "Ricardo") {
  return { name, email, password: PASSWORD, role, acceptedTermsVersion: CURRENT_TERMS_VERSION };
}

function login(email: string, password = PASSWORD, remoteAddress?: string) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/login",
    payload: { email, password },
    remoteAddress,
  });
}

function me(token?: string, authorization = token === undefined ? undefined : `Bearer ${token}`) {
  return testApp.app.inject({
    method: "GET",
    url: "/auth/me",
    headers: authorization === undefined ? {} : { authorization },
  });
}

function patchMe(token: string | undefined, payload: Record<string, unknown>) {
  return testApp.app.inject({
    method: "PATCH",
    url: "/auth/me",
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    payload,
  });
}

function patchNotifications(token: string | undefined, payload: Record<string, unknown>) {
  return testApp.app.inject({
    method: "PATCH",
    url: "/auth/account/notifications",
    headers: token === undefined ? {} : { authorization: `Bearer ${token}` },
    payload,
  });
}

function tokenOf(res: { body: string }): string {
  const body: unknown = JSON.parse(res.body);
  if (typeof body !== "object" || body === null || !("token" in body)) {
    throw new Error("response has no token");
  }
  return String(body.token);
}

/** `expires_at` as text, so the comparison keeps the microseconds Postgres stores. */
async function expiresAtText(tokenHash: string): Promise<string | undefined> {
  const [row] = await testApp.db
    .select({ value: sql<string>`${sessions.expiresAt}::text` })
    .from(sessions)
    .where(eq(sessions.tokenHash, tokenHash));
  return row?.value;
}

describe("POST /auth/signup", () => {
  it("creates the account, records the terms and logs in", async () => {
    const email = uniqueEmail();

    const res = await signup(signupBody(email.toUpperCase()));

    expect(res.statusCode).toBe(201);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = JSON.parse(res.body);
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.user).toEqual({
      id: expect.any(String),
      name: "Ricardo",
      email,
      role: "driver",
      emailVerified: false,
      notifyByEmail: true,
    });

    const rows = await rowsFor(testApp.db, email);
    expect(rows.users).toHaveLength(1);
    expect(rows.users[0]?.name).toBe("Ricardo");
    expect(rows.users[0]?.email).toBe(email);
    expect(rows.users[0]?.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(rows.users[0]?.passwordHash).not.toContain(PASSWORD);
    expect(rows.acceptances.map((row) => row.termsVersion)).toEqual([CURRENT_TERMS_VERSION]);
    expect(rows.sessions.map((row) => row.tokenHash)).toEqual([hashSessionToken(body.token)]);
  });

  it("answers 409 email_taken for an email that already has an account, in any case", async () => {
    const email = uniqueEmail();
    expect((await signup(signupBody(email))).statusCode).toBe(201);

    const res = await signup(signupBody(email.replace("test-", "TEST-"), "shipper"));

    expectApiError(res, 409, "email_taken");
    const rows = await rowsFor(testApp.db, email);
    expect(rows.users).toHaveLength(1);
    expect(rows.users[0]?.role).toBe("driver");
  });

  it("lets only one of two simultaneous signups with the same email through", async () => {
    const email = uniqueEmail();

    const [a, b] = await Promise.all([signup(signupBody(email)), signup(signupBody(email))]);

    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(1);
  });

  it("answers 409 terms_outdated for another terms version and creates nothing", async () => {
    const email = uniqueEmail();

    const res = await signup({ ...signupBody(email), acceptedTermsVersion: "2020-01-01" });

    expectApiError(res, 409, "terms_outdated");
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
  });

  it("AC-03.1 trims the name and stores it on the account and in the response", async () => {
    const email = uniqueEmail();

    const res = await signup({ ...signupBody(email), name: "  Ricardo  " });

    expect(res.statusCode).toBe(201);
    expect(JSON.parse(res.body).user.name).toBe("Ricardo");
    const rows = await rowsFor(testApp.db, email);
    expect(rows.users[0]?.name).toBe("Ricardo");
  });

  it.each([
    ["without a name", { name: undefined }],
    ["with a name of only spaces", { name: "   " }],
  ])("AC-03.1 answers 400 invalid_body %s and creates nothing", async (_label, change) => {
    const email = uniqueEmail();
    const body = { ...signupBody(email), ...change };

    const res = await signup(body);

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["name"],
    });
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
  });

  it("AC-03.1 never echoes an invalid name in the error body", async () => {
    const email = uniqueEmail();
    const name = "NomeSecreto".padEnd(61, "x");

    const res = await signup({ ...signupBody(email), name });

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["name"],
    });
    expect(res.body).not.toContain("NomeSecreto");
    expect(res.body).not.toContain(name);
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
  });

  it("AC-03.7 refuses a signup password of 9 characters and creates nothing", async () => {
    const email = uniqueEmail();

    const res = await signup({ ...signupBody(email), password: "123456789" });

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["password"],
    });
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
  });

  it("answers 400 invalid_body with the fields, never echoing the password", async () => {
    const res = await signup({
      name: "Ricardo",
      email: "not an email",
      password: "not the password",
      role: "admin",
    });

    const error = expectApiError(res, 400, "invalid_body");
    expect(error).toEqual({
      code: "invalid_body",
      fields: ["email", "role", "acceptedTermsVersion"],
    });
    expect(res.body).not.toContain("not the password");
    expect(res.body).not.toContain("not an email");
  });

  it("answers 400 invalid_body for malformed JSON, without echoing it", async () => {
    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/signup",
      headers: { "content-type": "application/json" },
      payload: '{"email": "secret-value@example.com", ',
    });

    expect(expectApiError(res, 400, "invalid_body")).toEqual({ code: "invalid_body", fields: [] });
    expect(res.body).not.toContain("secret-value");
  });

  it("answers 404 not_found for an unknown route", async () => {
    expectApiError(await testApp.app.inject({ method: "GET", url: "/nope" }), 404, "not_found");
  });
});

describe("POST /auth/login", () => {
  it("opens a new session; sessions on two devices coexist", async () => {
    const email = uniqueEmail();
    const first = tokenOf(await signup(signupBody(email)));

    const res = await login(email.toUpperCase());

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const second = tokenOf(res);
    expect(second).not.toBe(first);
    expect(JSON.parse(res.body).user).toMatchObject({ email, role: "driver" });
    expect((await rowsFor(testApp.db, email)).sessions).toHaveLength(2);
    expect((await me(first)).statusCode).toBe(200);
    expect((await me(second)).statusCode).toBe(200);
  });

  it("gives the same answer for an unknown email and a wrong password", async () => {
    const email = uniqueEmail();
    await signup(signupBody(email));

    const unknown = await login(uniqueEmail());
    const wrong = await login(email, "wrong password");

    expectApiError(unknown, 401, "invalid_credentials");
    expect(wrong.statusCode).toBe(unknown.statusCode);
    expect(wrong.body).toBe(unknown.body);
    expect((await rowsFor(testApp.db, email)).sessions).toHaveLength(1);
  });

  it("checks an unknown email against the dummy hash exactly once", async () => {
    await login(uniqueEmail(), "some password");

    expect(verifyPassword).toHaveBeenCalledOnce();
    expect(verifyPassword).toHaveBeenCalledWith("some password", await getDummyHash());
  });

  it("AC-03.7 still logs in an old account whose password has 8 characters", async () => {
    const email = uniqueEmail();
    const oldPassword = "12345678";
    await testApp.db
      .insert(users)
      .values({ email, passwordHash: await hashPassword(oldPassword), role: "driver" });

    const res = await login(email, oldPassword);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).user).toMatchObject({
      email,
      role: "driver",
      emailVerified: false,
    });
  });
});

describe("GET /auth/me", () => {
  it("returns the logged-in user", async () => {
    const { user, token } = await createUserWithSession(testApp.app, { role: "shipper" });

    const res = await me(token);

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(res.body)).toEqual({
      user: {
        id: user.id,
        name: null,
        email: user.email,
        role: "shipper",
        emailVerified: false,
        notifyByEmail: true,
      },
    });
  });

  it("returns the name of the account", async () => {
    const email = uniqueEmail();
    const token = tokenOf(await signup(signupBody(email, "driver", "Ricardo")));

    const res = await me(token);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      user: {
        id: expect.any(String),
        name: "Ricardo",
        email,
        role: "driver",
        emailVerified: false,
        notifyByEmail: true,
      },
    });
  });

  it("returns name: null for an old account inserted with a null name", async () => {
    const email = uniqueEmail();
    const [user] = await testApp.db
      .insert(users)
      .values({ email, passwordHash: "hash", role: "driver", name: null })
      .returning({ id: users.id });
    if (!user) throw new Error("insert returned no row");
    const token = await testApp.app.get(SessionService).create(testApp.db, user.id);

    const res = await me(token);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      user: {
        id: user.id,
        name: null,
        email,
        role: "driver",
        emailVerified: false,
        notifyByEmail: true,
      },
    });
  });

  it.each<[string, string | undefined]>([
    ["no header", undefined],
    ["a malformed header", "Bearer not-a-token"],
    ["an unknown token", `Bearer ${"A".repeat(43)}`],
  ])("answers 401 unauthorized with %s", async (_label, authorization) => {
    expectApiError(await me(undefined, authorization), 401, "unauthorized");
  });
});

describe("PATCH /auth/me", () => {
  it("updates the name, answers the new user and stores it", async () => {
    const email = uniqueEmail();
    const signedUp = JSON.parse((await signup(signupBody(email))).body);

    const res = await patchMe(signedUp.token, { name: "Ana Paula" });

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(res.body)).toEqual({
      user: {
        id: signedUp.user.id,
        name: "Ana Paula",
        email,
        role: "driver",
        emailVerified: false,
        notifyByEmail: true,
      },
    });
    expect((await rowsFor(testApp.db, email)).users[0]?.name).toBe("Ana Paula");
  });

  it("normalizes internal spaces before storing and answering", async () => {
    const email = uniqueEmail();
    const signedUp = JSON.parse((await signup(signupBody(email))).body);

    const res = await patchMe(signedUp.token, { name: "  Ana    Paula  " });

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).user.name).toBe("Ana Paula");
    expect((await rowsFor(testApp.db, email)).users[0]?.name).toBe("Ana Paula");
  });

  it("changes only the name of the session's user", async () => {
    const ownerEmail = uniqueEmail();
    const owner = JSON.parse((await signup(signupBody(ownerEmail, "driver", "Ricardo"))).body);
    const otherEmail = uniqueEmail();
    expect((await signup(signupBody(otherEmail, "shipper", "Beto"))).statusCode).toBe(201);

    const res = await patchMe(owner.token, { name: "Ana Paula" });

    expect(res.statusCode).toBe(200);
    expect((await rowsFor(testApp.db, ownerEmail)).users[0]?.name).toBe("Ana Paula");
    expect((await rowsFor(testApp.db, otherEmail)).users[0]?.name).toBe("Beto");
  });

  it("answers 401 unauthorized without a session", async () => {
    expectApiError(await patchMe(undefined, { name: "Ana Paula" }), 401, "unauthorized");
  });

  it("answers 401 unauthorized when the account is deleted before the update", async () => {
    const { user } = await createUserWithSession(testApp.app, { role: "driver" });
    await markAccountDeleted(testApp.db, user.id);

    const error = await testApp.app
      .get(AuthService)
      .updateName(user.id, { name: "Ana Paula" })
      .then(
        () => undefined,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getStatus()).toBe(401);
    expect((error as UnauthorizedException).getResponse()).toEqual({ code: "unauthorized" });
  });

  it.each([
    ["without a name", {}],
    ["with a blank name", { name: "   " }],
    ["with a name of 61 characters", { name: "NomeSecreto".padEnd(61, "x") }],
    ["with a newline", { name: "Ana\nPaula" }],
    ["with a bidi override", { name: "Ana\u202EPaula" }],
  ])("answers 400 invalid_body %s and keeps the stored name", async (_label, payload) => {
    const email = uniqueEmail();
    const signedUp = JSON.parse((await signup(signupBody(email, "driver", "Ricardo"))).body);

    const res = await patchMe(signedUp.token, payload);

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["name"],
    });
    expect(res.body).not.toContain("NomeSecreto");
    expect((await rowsFor(testApp.db, email)).users[0]?.name).toBe("Ricardo");
  });
});

describe("PATCH /auth/account/notifications", () => {
  it("turns the preference off, answers the updated AuthUser and stores it", async () => {
    const email = uniqueEmail();
    const signedUp = JSON.parse((await signup(signupBody(email))).body);

    const res = await patchNotifications(signedUp.token, { notifyByEmail: false });

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(res.body)).toEqual({
      id: signedUp.user.id,
      name: "Ricardo",
      email,
      role: "driver",
      emailVerified: false,
      notifyByEmail: false,
    });
    expect((await rowsFor(testApp.db, email)).users[0]?.notifyByEmail).toBe(false);
    expect(JSON.parse((await me(signedUp.token)).body).user.notifyByEmail).toBe(false);

    const again = await patchNotifications(signedUp.token, { notifyByEmail: true });
    expect(again.statusCode).toBe(200);
    expect(JSON.parse(again.body).notifyByEmail).toBe(true);
  });

  it("changes only the preference of the session's user", async () => {
    const ownerEmail = uniqueEmail();
    const owner = JSON.parse((await signup(signupBody(ownerEmail))).body);
    const otherEmail = uniqueEmail();
    expect((await signup(signupBody(otherEmail, "shipper", "Beto"))).statusCode).toBe(201);

    expect((await patchNotifications(owner.token, { notifyByEmail: false })).statusCode).toBe(200);
    expect((await rowsFor(testApp.db, ownerEmail)).users[0]?.notifyByEmail).toBe(false);
    expect((await rowsFor(testApp.db, otherEmail)).users[0]?.notifyByEmail).toBe(true);
  });

  it.each([
    ["without the field", {}],
    ["with a string", { notifyByEmail: "false" }],
    ["with a number", { notifyByEmail: 0 }],
  ])("answers 400 invalid_body %s", async (_label, payload) => {
    const email = uniqueEmail();
    const signedUp = JSON.parse((await signup(signupBody(email))).body);

    const res = await patchNotifications(signedUp.token, payload);

    expect(expectApiError(res, 400, "invalid_body")).toEqual({
      code: "invalid_body",
      fields: ["notifyByEmail"],
    });
    expect((await rowsFor(testApp.db, email)).users[0]?.notifyByEmail).toBe(true);
  });

  it("answers 401 unauthorized without a session", async () => {
    expectApiError(
      await patchNotifications(undefined, { notifyByEmail: false }),
      401,
      "unauthorized",
    );
  });
});

describe("session deadlines", () => {
  it("refuses a session expired after 30 days without use", async () => {
    const { token, tokenHash } = await createUserWithSession(testApp.app, { role: "driver" });
    await ageSession(testApp.db, tokenHash, { createdDaysAgo: 31, expiresInDays: -1 });

    expectApiError(await me(token), 401, "unauthorized");
  });

  it("refuses a session older than 180 days even if expires_at says otherwise", async () => {
    const { token, tokenHash } = await createUserWithSession(testApp.app, { role: "driver" });
    await ageSession(testApp.db, tokenHash, { createdDaysAgo: 181, expiresInDays: 10 });

    expectApiError(await me(token), 401, "unauthorized");
  });

  it("pushes the deadline back to 30 days when it is used after a day", async () => {
    const { token, tokenHash } = await createUserWithSession(testApp.app, { role: "driver" });
    await ageSession(testApp.db, tokenHash, { createdDaysAgo: 2, expiresInDays: 28 });

    expect((await me(token)).statusCode).toBe(200);

    const [row] = await testApp.db
      .select({
        inWindow: sql<boolean>`${sessions.expiresAt} between now() + make_interval(days => ${SESSION_TTL_DAYS}) - interval '5 seconds' and now() + make_interval(days => ${SESSION_TTL_DAYS})`,
      })
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash));
    expect(row?.inWindow).toBe(true);
    expect((await me(token)).statusCode).toBe(200);
  });

  it("does not write a session used less than a day ago", async () => {
    const { token, tokenHash } = await createUserWithSession(testApp.app, { role: "driver" });
    await ageSession(testApp.db, tokenHash, { createdDaysAgo: 1, expiresInDays: 29.5 });
    const before = await expiresAtText(tokenHash);

    expect((await me(token)).statusCode).toBe(200);

    expect(before).toBeDefined();
    expect(await expiresAtText(tokenHash)).toEqual(before);
  });

  it("never renews past 180 days since login", async () => {
    const { token, tokenHash } = await createUserWithSession(testApp.app, { role: "driver" });
    // 2 days left, so the renewal runs; now + 30 days would pass the cap (created_at + 180 = now + 5).
    await ageSession(testApp.db, tokenHash, { createdDaysAgo: 175, expiresInDays: 2 });
    const beforeRenewal = await expiresAtText(tokenHash);

    expect((await me(token)).statusCode).toBe(200);
    expect(await expiresAtText(tokenHash)).not.toEqual(beforeRenewal);

    const [row] = await testApp.db
      .select({
        atCap: sql<boolean>`${sessions.expiresAt} = ${sessions.createdAt} + make_interval(days => ${SESSION_MAX_AGE_DAYS})`,
      })
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash));
    expect(row?.atCap).toBe(true);
    const atCap = await expiresAtText(tokenHash);

    expect((await me(token)).statusCode).toBe(200);
    expect(await expiresAtText(tokenHash)).toEqual(atCap);
  });
});

describe("POST /auth/logout", () => {
  it("ends only the current session, at once", async () => {
    const email = uniqueEmail();
    const first = tokenOf(await signup(signupBody(email)));
    const second = tokenOf(await login(email));

    const res = await testApp.app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { authorization: `Bearer ${first}` },
    });

    expect(res.statusCode).toBe(204);
    expectApiError(await me(first), 401, "unauthorized");
    expect((await me(second)).statusCode).toBe(200);
    expect((await rowsFor(testApp.db, email)).sessions).toHaveLength(1);
  });

  it("answers 401 without a session", async () => {
    expectApiError(
      await testApp.app.inject({ method: "POST", url: "/auth/logout" }),
      401,
      "unauthorized",
    );
  });
});

/** Rows of the three login scopes for one email and IP (attempts and window end, from the db). */
async function loginRows(email: string, ip: string) {
  return {
    ip: await storedThrottleRow(testApp.db, "login_ip", { ip }),
    emailIp: await storedThrottleRow(testApp.db, "login_email_ip", { email, ip }),
    email: await storedThrottleRow(testApp.db, "login_email", { email }),
  };
}

async function signedUp(): Promise<string> {
  const email = uniqueEmail();
  expect((await signup(signupBody(email))).statusCode).toBe(201);
  return email;
}

/** `times` wrong logins in sequence from `ip`, each answering 401. */
async function wrongLogins(email: string, ip: string, times: number) {
  for (let i = 0; i < times; i += 1) {
    expectApiError(await login(email, "wrong password", ip), 401, "invalid_credentials");
  }
}

function expectTooManyAttempts(res: { statusCode: number; body: string; headers: object }) {
  expectApiError(res, 429, "too_many_attempts");
  const retryAfter: unknown = Reflect.get(res.headers, "retry-after");
  expect(Number(retryAfter)).toBeGreaterThan(0);
}

const EMAIL_IP_LIMIT = THROTTLE_RULES.login_email_ip.limit;
const IP_LIMIT = THROTTLE_RULES.login_ip.limit;
const EMAIL_LIMIT = THROTTLE_RULES.login_email.limit;
const SIGNUP_LIMIT = THROTTLE_RULES.signup_ip.limit;

describe("login attempt limits (rule 11)", () => {
  it("blocks the 11th attempt from the same IP even with the right password, without a hash", async () => {
    const email = await signedUp();
    const ip = uniqueIp();
    await wrongLogins(email, ip, EMAIL_IP_LIMIT);
    vi.mocked(verifyPassword).mockClear();

    expectTooManyAttempts(await login(email, PASSWORD, ip));

    expect(verifyPassword).not.toHaveBeenCalled();
  });

  it("gives login_ip back when login_email_ip blocks the attempt", async () => {
    const email = await signedUp();
    const ip = uniqueIp();
    await wrongLogins(email, ip, EMAIL_IP_LIMIT);
    const before = await loginRows(email, ip);

    expectTooManyAttempts(await login(email, "wrong password", ip));

    const after = await loginRows(email, ip);
    expect(before.ip?.attempts).toBe(EMAIL_IP_LIMIT);
    expect(after.ip).toEqual(before.ip);
  });

  it("lets the 10th attempt in with the right password and clears both email counters", async () => {
    const email = await signedUp();
    const ip = uniqueIp();
    await wrongLogins(email, ip, EMAIL_IP_LIMIT - 1);

    expect((await login(email, PASSWORD, ip)).statusCode).toBe(200);

    const rows = await loginRows(email, ip);
    expect(rows.emailIp).toBeUndefined();
    expect(rows.email).toBeUndefined();
    expect(rows.ip?.attempts).toBe(EMAIL_IP_LIMIT - 1);
  });

  it("answers the same 429 for an email without an account", async () => {
    const email = uniqueEmail();
    const ip = uniqueIp();
    await wrongLogins(email, ip, EMAIL_IP_LIMIT);

    expectTooManyAttempts(await login(email, PASSWORD, ip));
  });

  it("blocks only the IP that failed: the right password from another IP gets in", async () => {
    const email = await signedUp();
    await wrongLogins(email, uniqueIp(), EMAIL_IP_LIMIT);

    expect((await login(email, PASSWORD, uniqueIp())).statusCode).toBe(200);
  });

  it("blocks an email past the distributed ceiling, from any IP, without a hash", async () => {
    const email = await signedUp();
    await seedThrottle(testApp.db, "login_email", { email }, EMAIL_LIMIT);
    vi.mocked(verifyPassword).mockClear();

    const ip = uniqueIp();

    expectTooManyAttempts(await login(email, PASSWORD, ip));

    expect(verifyPassword).not.toHaveBeenCalled();
    const rows = await loginRows(email, ip);
    expect(rows.ip).toBeUndefined();
    expect(rows.emailIp).toBeUndefined();
  });

  it("blocks an IP after 50 failures, before touching the email counters", async () => {
    const ip = uniqueIp();
    // In sequence: in parallel, the hash limiter (2 + 16 per worker) would answer 503.
    for (let i = 0; i < IP_LIMIT; i += 1) {
      expectApiError(await login(uniqueEmail(), "wrong password", ip), 401, "invalid_credentials");
    }
    const email = uniqueEmail();

    expectTooManyAttempts(await login(email, "wrong password", ip));

    const rows = await loginRows(email, ip);
    expect(rows.emailIp).toBeUndefined();
    expect(rows.email).toBeUndefined();
  });

  it("never blocks right logins from one IP (CGNAT): only failures count", async () => {
    const email = await signedUp();
    const ip = uniqueIp();
    // In sequence: in parallel, the hash limiter (2 + 16 per worker) would answer 503.
    for (let i = 0; i < IP_LIMIT + 1; i += 1) {
      expect((await login(email, PASSWORD, ip)).statusCode).toBe(200);
    }

    expect((await loginRows(email, ip)).ip).toBeUndefined();
  });

  it("does not take an attempt for an invalid body", async () => {
    const ip = uniqueIp();

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/login",
      payload: { email: "not an email" },
      remoteAddress: ip,
    });

    expectApiError(res, 400, "invalid_body");
    expect(await throttleRow(testApp.db, "login_ip", { ip })).toBeUndefined();
  });
});

describe("signup attempt limits", () => {
  it("counts every signup from one IP, 409 included, and refuses the 31st", async () => {
    const ip = uniqueIp();
    const repeated = uniqueEmail();
    // In sequence: in parallel, the hash limiter (2 + 16 per worker) would answer 503.
    expect((await signup(signupBody(repeated), ip)).statusCode).toBe(201);
    expectApiError(await signup(signupBody(repeated), ip), 409, "email_taken");
    for (let i = 2; i < SIGNUP_LIMIT; i += 1) {
      expect((await signup(signupBody(uniqueEmail()), ip)).statusCode).toBe(201);
    }
    const email = uniqueEmail();

    expectTooManyAttempts(await signup(signupBody(email), ip));

    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
  });

  it("checks the limit before the terms version", async () => {
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "signup_ip", { ip }, SIGNUP_LIMIT);

    const res = await signup(
      { ...signupBody(uniqueEmail()), acceptedTermsVersion: "2020-01-01" },
      ip,
    );

    expectTooManyAttempts(res);
  });
});

describe("hash capacity (503)", () => {
  it("answers 503 with Retry-After: 1 on login and gives every attempt back", async () => {
    const email = await signedUp();
    const ip = uniqueIp();
    await wrongLogins(email, ip, 2);
    const before = await loginRows(email, ip);
    const run = vi.spyOn(hashLimiter, "run").mockRejectedValueOnce(new CapacityExceededError());

    const res = await login(email, PASSWORD, ip);
    run.mockRestore();

    expectApiError(res, 503, "service_unavailable");
    expect(res.headers["retry-after"]).toBe("1");
    expect(before.ip?.attempts).toBe(2);
    expect(await loginRows(email, ip)).toEqual(before);
  });

  it("answers 503 with Retry-After: 1 on signup and gives the attempt back", async () => {
    const ip = uniqueIp();
    await signedUpFrom(ip);
    const before = await storedThrottleRow(testApp.db, "signup_ip", { ip });
    const run = vi.spyOn(hashLimiter, "run").mockRejectedValueOnce(new CapacityExceededError());
    const email = uniqueEmail();

    const res = await signup(signupBody(email), ip);
    run.mockRestore();

    expectApiError(res, 503, "service_unavailable");
    expect(res.headers["retry-after"]).toBe("1");
    expect(before?.attempts).toBe(1);
    expect(await storedThrottleRow(testApp.db, "signup_ip", { ip })).toEqual(before);
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
  });
});

async function signedUpFrom(ip: string): Promise<void> {
  expect((await signup(signupBody(uniqueEmail()), ip)).statusCode).toBe(201);
}

describe("client IP", () => {
  it("ignores X-Forwarded-For with TRUST_PROXY=false", async () => {
    const ip = uniqueIp();
    const forwarded = [uniqueIp(), uniqueIp()];

    for (const header of forwarded) {
      const res = await inject(testApp.app, {
        method: "POST",
        url: "/auth/login",
        payload: { email: uniqueEmail(), password: "wrong password" },
        remoteAddress: ip,
        headers: { "x-forwarded-for": header },
      });
      expectApiError(res, 401, "invalid_credentials");
    }

    expect((await throttleRow(testApp.db, "login_ip", { ip }))?.attempts).toBe(2);
    for (const header of forwarded) {
      expect(await throttleRow(testApp.db, "login_ip", { ip: header })).toBeUndefined();
    }
  });

  it("counts the client from X-Forwarded-For behind a trusted proxy", async () => {
    const proxied = await createTestApp({ env: { TRUST_PROXY: ["127.0.0.1"] } });
    try {
      const client = uniqueIp();

      const res = await proxied.app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { email: uniqueEmail(), password: "wrong password" },
        remoteAddress: "127.0.0.1",
        headers: { "x-forwarded-for": client },
      });

      expectApiError(res, 401, "invalid_credentials");
      expect((await throttleRow(testApp.db, "login_ip", { ip: client }))?.attempts).toBe(1);
      expect(await throttleRow(testApp.db, "login_ip", { ip: "127.0.0.1" })).toBeUndefined();
    } finally {
      await proxied.app.close();
    }
  });
});
