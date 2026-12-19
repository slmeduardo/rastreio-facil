import { randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import { adminVerifyResponseSchema } from "@rastreio/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { THROTTLE_RULES } from "../auth/auth.constants.js";
import { hashSessionToken } from "../auth/session-token.js";
import { adminActions, adminLoginCodes, adminSessions, admins } from "../db/schema.js";
import { assertDefaultInjectIpUnused } from "../db/test-database.js";
import {
  adminLoginRequest,
  adminVerifyRequest,
  challengeIdOf,
  createAdmin,
  lastAdminCode,
  loginAdmin,
} from "../test/admin-fixtures.js";
import {
  createUserWithSession,
  expectApiError,
  mailsTo,
  seedThrottle,
  throttleRow,
  uniqueEmail,
  uniqueIp,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";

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

function actionsRequest(app: TestApp, token?: string) {
  return app.app.inject({
    method: "GET",
    url: "/admin/actions",
    headers: token === undefined ? {} : { "x-admin-session": token },
  });
}

function verifyBodyOf(res: { body: string }) {
  return adminVerifyResponseSchema.parse(JSON.parse(res.body));
}

function challengeAdminId(challengeId: string) {
  return testApp.db
    .select({ adminId: adminLoginCodes.adminId })
    .from(adminLoginCodes)
    .where(eq(adminLoginCodes.id, challengeId))
    .then((rows) => rows[0]);
}

describe("admin sign-in (AC-12.1)", () => {
  it("AC-12.1 signs in with the right password and the emailed code, creating an admin session", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const loginIp = uniqueIp();

    const login = await adminLoginRequest(testApp.app, created.email, created.password, loginIp);
    expect(login.statusCode).toBe(200);
    expect(login.headers["cache-control"]).toBe("no-store");
    const challengeId = challengeIdOf(login);
    expect(challengeId).toMatch(/^[0-9a-f-]{36}$/);

    const { subject, text, code } = lastAdminCode(testApp.app, created.email);
    expect(subject).toBe("Seu código do painel");
    expect(subject).not.toContain(code);
    expect(text).toContain(code);

    const verifyIp = uniqueIp();
    const verify = await adminVerifyRequest(testApp.app, challengeId, code, verifyIp);
    expect(verify.statusCode).toBe(200);
    expect(verify.headers["cache-control"]).toBe("no-store");
    const body = verifyBodyOf(verify);
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(body.admin).toEqual({ email: created.email, role: "superadmin" });

    const [session] = await testApp.db
      .select()
      .from(adminSessions)
      .where(eq(adminSessions.tokenHash, hashSessionToken(body.token)));
    expect(session).toMatchObject({ adminId: created.admin.id, ip: verifyIp });
    const [timing] = await testApp.db
      .select({
        ttlSeconds: sql<number>`extract(epoch from ${adminSessions.expiresAt} - ${adminSessions.createdAt})::int`,
      })
      .from(adminSessions)
      .where(eq(adminSessions.id, session?.id ?? ""));
    expect(timing?.ttlSeconds).toBe(8 * 60 * 60);

    const loginLogs = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "login"), eq(adminActions.adminId, created.admin.id)));
    expect(loginLogs).toHaveLength(1);
    expect(loginLogs[0]).toMatchObject({
      adminId: created.admin.id,
      ip: verifyIp,
      action: "login",
      targetType: null,
      targetId: null,
      reason: null,
      before: null,
      after: null,
    });
    expect(JSON.stringify(loginLogs[0])).not.toContain(body.token);
    expect(JSON.stringify(loginLogs[0])).not.toContain(created.email);
  });

  it("AC-12.1 records login_failed for a known admin without secrets and skips unknown e-mails", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const login = await adminLoginRequest(testApp.app, created.email, created.password);
    const challengeId = challengeIdOf(login);
    const verifyIp = uniqueIp();

    const failed = await adminVerifyRequest(testApp.app, challengeId, "000000", verifyIp);
    expectApiError(failed, 401, "invalid_credentials");
    const logs = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(eq(adminActions.action, "login_failed"), eq(adminActions.adminId, created.admin.id)),
      );
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      adminId: created.admin.id,
      ip: verifyIp,
      action: "login_failed",
      targetType: null,
      targetId: null,
      reason: null,
      before: null,
      after: null,
    });
    const serialized = JSON.stringify(logs[0]);
    expect(serialized).not.toContain(created.email);
    expect(serialized).not.toContain("000000");

    const unknownEmail = uniqueEmail();
    const unknownLogin = await adminLoginRequest(testApp.app, unknownEmail, "any password");
    const unknownChallenge = challengeIdOf(unknownLogin);
    const before = await testApp.db
      .select({ id: adminActions.id })
      .from(adminActions)
      .where(eq(adminActions.action, "login_failed"));
    const unknownVerify = await adminVerifyRequest(testApp.app, unknownChallenge, "000000");
    expectApiError(unknownVerify, 401, "invalid_credentials");
    const after = await testApp.db
      .select({ id: adminActions.id })
      .from(adminActions)
      .where(eq(adminActions.action, "login_failed"));
    expect(after).toHaveLength(before.length);
  });

  it("AC-12.1 gives the same 200 shape and sends no email for an unknown email, wrong password or disabled admin", async () => {
    const created = await createAdmin(testApp.app, "support");
    const unknownEmail = uniqueEmail();
    const disabled = await createAdmin(testApp.app, "superadmin");
    await testApp.db
      .update(admins)
      .set({ disabledAt: sql`now()` })
      .where(eq(admins.id, disabled.admin.id));

    const attempts = [
      await adminLoginRequest(testApp.app, unknownEmail, "any password"),
      await adminLoginRequest(testApp.app, created.email, "the wrong password"),
      await adminLoginRequest(testApp.app, disabled.email, disabled.password),
    ];

    for (const res of attempts) {
      expect(res.statusCode).toBe(200);
      const body: unknown = JSON.parse(res.body);
      expect(body).toEqual({ challengeId: expect.stringMatching(/^[0-9a-f-]{36}$/) });
      const challengeId = challengeIdOf(res);
      expect(await challengeAdminId(challengeId)).toEqual({ adminId: null });
    }
    expect(mailsTo(testApp.app, unknownEmail)).toEqual([]);
    expect(mailsTo(testApp.app, created.email)).toEqual([]);
    expect(mailsTo(testApp.app, disabled.email)).toEqual([]);
  });

  it("AC-12.1 accepts the code only once", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, created.admin);

    const again = await adminVerifyRequest(testApp.app, session.challengeId, session.code);

    expectApiError(again, 401, "invalid_credentials");
    const [challenge] = await testApp.db
      .select({ usedAt: adminLoginCodes.usedAt })
      .from(adminLoginCodes)
      .where(eq(adminLoginCodes.id, session.challengeId));
    expect(challenge?.usedAt).not.toBeNull();
  });

  it("AC-12.1 refuses an expired code", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const login = await adminLoginRequest(testApp.app, created.email, created.password);
    const challengeId = challengeIdOf(login);
    const { code } = lastAdminCode(testApp.app, created.email);
    await testApp.db
      .update(adminLoginCodes)
      .set({
        createdAt: sql`now() - interval '11 minutes'`,
        expiresAt: sql`now() - interval '1 minute'`,
      })
      .where(eq(adminLoginCodes.id, challengeId));

    const res = await adminVerifyRequest(testApp.app, challengeId, code);

    expectApiError(res, 401, "invalid_credentials");
  });

  it("AC-12.1 refuses after 5 wrong codes and kills the challenge", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const login = await adminLoginRequest(testApp.app, created.email, created.password);
    const challengeId = challengeIdOf(login);
    const { code } = lastAdminCode(testApp.app, created.email);

    for (let attempt = 0; attempt < 5; attempt++) {
      const res = await adminVerifyRequest(testApp.app, challengeId, "000000");
      expectApiError(res, 401, "invalid_credentials");
    }
    const sixth = await adminVerifyRequest(testApp.app, challengeId, "000000");
    expectApiError(sixth, 401, "invalid_credentials");
    const withRightCode = await adminVerifyRequest(testApp.app, challengeId, code);
    expectApiError(withRightCode, 401, "invalid_credentials");

    const [challenge] = await testApp.db
      .select({ attempts: adminLoginCodes.attempts, usedAt: adminLoginCodes.usedAt })
      .from(adminLoginCodes)
      .where(eq(adminLoginCodes.id, challengeId));
    expect(challenge).toEqual({ attempts: 5, usedAt: null });
  });

  it("AC-12.1 throttles login by IP and email and verify by IP with 429 and Retry-After", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const ip = uniqueIp();
    await seedThrottle(testApp.db, "admin_login_ip", { ip }, THROTTLE_RULES.admin_login_ip.limit);

    const loginByIp = await adminLoginRequest(testApp.app, created.email, created.password, ip);
    expectApiError(loginByIp, 429, "too_many_attempts");
    expect(Number(loginByIp.headers["retry-after"])).toBeGreaterThan(0);

    const freshIp = uniqueIp();
    await seedThrottle(
      testApp.db,
      "admin_login_email",
      { email: created.email },
      THROTTLE_RULES.admin_login_email.limit,
    );
    const loginByEmail = await adminLoginRequest(
      testApp.app,
      created.email,
      created.password,
      freshIp,
    );
    expectApiError(loginByEmail, 429, "too_many_attempts");
    expect(Number(loginByEmail.headers["retry-after"])).toBeGreaterThan(0);
    expect(mailsTo(testApp.app, created.email)).toEqual([]);

    const verifyIp = uniqueIp();
    await seedThrottle(
      testApp.db,
      "admin_verify_ip",
      { ip: verifyIp },
      THROTTLE_RULES.admin_verify_ip.limit,
    );
    const verify = await adminVerifyRequest(testApp.app, randomUUID(), "123456", verifyIp);
    expectApiError(verify, 429, "too_many_attempts");
    expect(Number(verify.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("AC-12.1 caps failed codes per admin at 20 in 24 h, disables new challenges and logs a warning", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const challengeIds: string[] = [];
    for (let index = 0; index < 5; index++) {
      const login = await adminLoginRequest(testApp.app, created.email, created.password);
      expect(login.statusCode).toBe(200);
      challengeIds.push(challengeIdOf(login));
    }
    expect(mailsTo(testApp.app, created.email)).toHaveLength(5);
    const limit = THROTTLE_RULES.admin_verify_admin.limit;
    expect(limit).toBe(20);
    for (const challengeId of challengeIds.slice(0, 4)) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const res = await adminVerifyRequest(testApp.app, challengeId, "000000");
        expectApiError(res, 401, "invalid_credentials");
      }
    }
    expect(
      await throttleRow(testApp.db, "admin_verify_admin", { email: created.admin.id }),
    ).toMatchObject({ attempts: 20 });

    // Reaching the ceiling disables new challenges for this admin, without changing the response.
    const blockedLogin = await adminLoginRequest(testApp.app, created.email, created.password);
    expect(blockedLogin.statusCode).toBe(200);
    const blockedChallenge = challengeIdOf(blockedLogin);
    expect(await challengeAdminId(blockedChallenge)).toEqual({ adminId: null });
    expect(mailsTo(testApp.app, created.email)).toHaveLength(5);
    expectApiError(
      await adminVerifyRequest(testApp.app, blockedChallenge, "000000"),
      401,
      "invalid_credentials",
    );

    const remaining = challengeIds[4];
    if (remaining === undefined) throw new Error("missing live challenge");
    const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation(() => {});
    try {
      const overLimit = await adminVerifyRequest(testApp.app, remaining, "000000");
      expectApiError(overLimit, 429, "too_many_attempts");
      expect(Number(overLimit.headers["retry-after"])).toBeGreaterThan(0);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("ceiling"));
    } finally {
      warn.mockRestore();
    }
    const row = await throttleRow(testApp.db, "admin_verify_admin", { email: created.admin.id });
    expect(row?.attempts).toBe(21);
    expect(row?.expiresInSeconds).toBeGreaterThan(0);
  });

  it("AC-12.1 answers 400 invalid_body for a malformed code", async () => {
    const res = await adminVerifyRequest(testApp.app, randomUUID(), "12345");

    expectApiError(res, 400, "invalid_body");
  });
});

describe("admin session isolation and expiry (AC-12.2)", () => {
  it("AC-12.2 expires a session after 30 minutes idle", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, created.admin);
    expect((await actionsRequest(testApp, session.token)).statusCode).toBe(200);

    await testApp.db
      .update(adminSessions)
      .set({ lastSeenAt: sql`now() - interval '31 minutes'` })
      .where(eq(adminSessions.tokenHash, hashSessionToken(session.token)));

    expectApiError(await actionsRequest(testApp, session.token), 401, "unauthorized");
  });

  it("AC-12.2 expires a session after 8 hours even when recently used", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, created.admin);

    await testApp.db
      .update(adminSessions)
      .set({
        createdAt: sql`now() - interval '9 hours'`,
        expiresAt: sql`now() - interval '1 hour'`,
        lastSeenAt: sql`now() - interval '1 minute'`,
      })
      .where(eq(adminSessions.tokenHash, hashSessionToken(session.token)));

    expectApiError(await actionsRequest(testApp, session.token), 401, "unauthorized");
  });

  it("AC-12.2 does not accept a user token in x-admin-session", async () => {
    const user = await createUserWithSession(testApp.app, { role: "driver" });

    expectApiError(await actionsRequest(testApp, user.token), 401, "unauthorized");
  });

  it("AC-12.2 does not accept an admin token as a user Bearer token", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, created.admin);

    const res = await testApp.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${session.token}` },
    });

    expectApiError(res, 401, "unauthorized");
  });

  it("AC-12.2 logout deletes the admin session", async () => {
    const created = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, created.admin);

    const logout = await testApp.app.inject({
      method: "POST",
      url: "/admin/logout",
      headers: { "x-admin-session": session.token },
    });

    expect(logout.statusCode).toBe(204);
    const rows = await testApp.db
      .select({ id: adminSessions.id })
      .from(adminSessions)
      .where(
        and(
          eq(adminSessions.tokenHash, hashSessionToken(session.token)),
          eq(adminSessions.adminId, created.admin.id),
        ),
      );
    expect(rows).toEqual([]);
    expectApiError(await actionsRequest(testApp, session.token), 401, "unauthorized");

    const logoutLogs = await testApp.db
      .select()
      .from(adminActions)
      .where(and(eq(adminActions.action, "logout"), eq(adminActions.adminId, created.admin.id)));
    expect(logoutLogs).toHaveLength(1);
    expect(logoutLogs[0]).toMatchObject({
      adminId: created.admin.id,
      action: "logout",
      targetType: null,
      targetId: null,
      reason: null,
      before: null,
      after: null,
    });
    expect(JSON.stringify(logoutLogs[0])).not.toContain(session.token);
  });
});

describe("admin IP allowlist (AC-12.3)", () => {
  it("AC-12.3 answers 404 outside ADMIN_ALLOWED_IPS and works inside it", async () => {
    const restricted = await createTestApp({ env: { ADMIN_ALLOWED_IPS: ["10.20.0.0/16"] } });
    try {
      const created = await createAdmin(restricted.app, "superadmin");
      const insideLoginIp = "10.20.1.5";

      const login = await adminLoginRequest(
        restricted.app,
        created.email,
        created.password,
        insideLoginIp,
      );
      expect(login.statusCode).toBe(200);
      const challengeId = challengeIdOf(login);
      const { code } = lastAdminCode(restricted.app, created.email);
      const verify = await adminVerifyRequest(restricted.app, challengeId, code, "10.20.2.7");
      expect(verify.statusCode).toBe(200);
      const token = verifyBodyOf(verify).token;

      const insideActions = await restricted.app.inject({
        method: "GET",
        url: "/admin/actions",
        remoteAddress: "10.20.1.5",
        headers: { "x-admin-session": token },
      });
      expect(insideActions.statusCode).toBe(200);

      const challengesBefore = await restricted.db
        .select({ id: adminLoginCodes.id })
        .from(adminLoginCodes)
        .where(eq(adminLoginCodes.adminId, created.admin.id));
      const outsideLogin = await adminLoginRequest(
        restricted.app,
        created.email,
        created.password,
        "192.0.2.10",
      );
      expectApiError(outsideLogin, 404, "not_found");
      const unknownRoute = await restricted.app.inject({
        method: "GET",
        url: "/no-such-route",
        remoteAddress: "10.20.1.5",
      });
      expectApiError(unknownRoute, 404, "not_found");
      expect(outsideLogin.body).toBe(unknownRoute.body);
      const challengesAfter = await restricted.db
        .select({ id: adminLoginCodes.id })
        .from(adminLoginCodes)
        .where(eq(adminLoginCodes.adminId, created.admin.id));
      expect(challengesAfter).toHaveLength(challengesBefore.length);

      const outsideActions = await restricted.app.inject({
        method: "GET",
        url: "/admin/actions",
        remoteAddress: "192.0.2.10",
        headers: { "x-admin-session": token },
      });
      expectApiError(outsideActions, 404, "not_found");
      expect(outsideActions.body).toBe(unknownRoute.body);
    } finally {
      await restricted.app.close();
    }
  });

  it("AC-12.3 allows only loopback when ADMIN_ALLOWED_IPS is empty outside production", async () => {
    const loopbackOnly = await createTestApp({ env: { ADMIN_ALLOWED_IPS: [] } });
    try {
      // An invalid body passes the IP guard and reaches validation (400), proving the IP was allowed.
      const loopback = await loopbackOnly.app.inject({
        method: "POST",
        url: "/admin/login",
        payload: {},
        remoteAddress: "127.0.0.1",
      });
      expectApiError(loopback, 400, "invalid_body");

      const outside = await loopbackOnly.app.inject({
        method: "POST",
        url: "/admin/login",
        payload: {},
        remoteAddress: "10.20.1.5",
      });
      expectApiError(outside, 404, "not_found");
    } finally {
      await loopbackOnly.app.close();
    }
  });
});
