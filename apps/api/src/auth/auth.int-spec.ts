import { CURRENT_TERMS_VERSION, type UserRole } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sessions } from "../db/schema.js";
import {
  ageSession,
  createUserWithSession,
  expectApiError,
  rowsFor,
  uniqueEmail,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { SESSION_MAX_AGE_DAYS, SESSION_TTL_DAYS } from "./auth.constants.js";
import { getDummyHash, verifyPassword } from "./password.js";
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
  await testApp.app.close();
});

beforeEach(() => {
  vi.mocked(verifyPassword).mockClear();
});

function signup(body: Record<string, unknown>) {
  return testApp.app.inject({ method: "POST", url: "/auth/signup", payload: body });
}

function signupBody(email: string, role: UserRole = "driver") {
  return { email, password: PASSWORD, role, acceptedTermsVersion: CURRENT_TERMS_VERSION };
}

function login(email: string, password = PASSWORD) {
  return testApp.app.inject({ method: "POST", url: "/auth/login", payload: { email, password } });
}

function me(token?: string, authorization = token === undefined ? undefined : `Bearer ${token}`) {
  return testApp.app.inject({
    method: "GET",
    url: "/auth/me",
    headers: authorization === undefined ? {} : { authorization },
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
      email,
      role: "driver",
      emailVerified: false,
    });

    const rows = await rowsFor(testApp.db, email);
    expect(rows.users).toHaveLength(1);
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

  it("answers 400 invalid_body with the fields, never echoing the password", async () => {
    const res = await signup({ email: "not an email", password: "short-pw", role: "admin" });

    const error = expectApiError(res, 400, "invalid_body");
    expect(error).toEqual({
      code: "invalid_body",
      fields: ["email", "role", "acceptedTermsVersion"],
    });
    expect(res.body).not.toContain("short-pw");
    expect(res.body).not.toContain("not an email");
  });

  it("answers 400 invalid_body for malformed JSON, without echoing it", async () => {
    const res = await testApp.app.inject({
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
});

describe("GET /auth/me", () => {
  it("returns the logged-in user", async () => {
    const { user, token } = await createUserWithSession(testApp.app, { role: "shipper" });

    const res = await me(token);

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(res.body)).toEqual({
      user: { id: user.id, email: user.email, role: "shipper", emailVerified: false },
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
