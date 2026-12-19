import { randomUUID } from "node:crypto";
import {
  accountExportSchema,
  adminUnbanDeviceResponseSchema,
  adminUserDetailResponseSchema,
  authResponseSchema,
  CURRENT_TERMS_VERSION,
  RULES,
} from "@rastreio/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminActions,
  bannedInstallations,
  installationBanLifts,
  userDevices,
  users,
} from "../db/schema.js";
import { createAdmin, loginAdmin } from "../test/admin-fixtures.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
  issueEmailToken,
  uniqueEmail,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { DeviceService } from "./device.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

function deviceHeaders(
  installationId: string,
  overrides: Record<string, string> = {},
): Record<string, string> {
  return {
    "x-installation-id": installationId,
    "x-app-platform": "ios",
    "x-app-version": "1.2.3",
    "x-os-version": "17.4",
    ...overrides,
  };
}

function signupBody(email: string, role: "shipper" | "driver" = "shipper") {
  return {
    name: "Ana Paula",
    email,
    password: FIXTURE_PASSWORD,
    role,
    acceptedTermsVersion: CURRENT_TERMS_VERSION,
  };
}

function signup(email: string, headers: Record<string, string>) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/signup",
    headers,
    payload: signupBody(email),
  });
}

function login(email: string, password: string, headers: Record<string, string>) {
  return inject(testApp.app, {
    method: "POST",
    url: "/auth/login",
    headers,
    payload: { email, password },
  });
}

function call(
  token: string,
  method: "GET" | "POST",
  url: string,
  headers: Record<string, string> = {},
  payload?: object,
) {
  return inject(testApp.app, {
    method,
    url,
    headers: { authorization: `Bearer ${token}`, ...headers },
    ...(payload === undefined ? {} : { payload }),
  });
}

function adminCall(token: string, method: "GET" | "POST", url: string, payload?: object) {
  return inject(testApp.app, {
    method,
    url,
    headers: { "x-admin-session": token },
    ...(payload === undefined ? {} : { payload }),
  });
}

function deviceRows(userId: string) {
  return testApp.db
    .select()
    .from(userDevices)
    .where(eq(userDevices.userId, userId))
    .orderBy(asc(userDevices.firstSeenAt), asc(userDevices.id));
}

async function deviceRow(userId: string, installationId: string) {
  const rows = await deviceRows(userId);
  return rows.find((row) => row.installationId === installationId);
}

describe("device info (AC-17.1)", () => {
  it("AC-17.1 records the device at signup, login and authenticated requests, at most hourly, ignoring absent or invalid headers", async () => {
    const email = uniqueEmail();
    const installationId = randomUUID();
    const headers = deviceHeaders(installationId);

    const signupRes = await signup(email, headers);
    expect(signupRes.statusCode).toBe(201);
    const signupBody = authResponseSchema.parse(JSON.parse(signupRes.body));
    const userId = signupBody.user.id;

    let rows = await deviceRows(userId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      installationId,
      platform: "ios",
      appVersion: "1.2.3",
      osVersion: "17.4",
    });

    // Login with another installation creates its own row for the same account.
    const loginDevice = randomUUID();
    const loginHeaders = deviceHeaders(loginDevice, {
      "x-app-platform": "android",
      "x-app-version": "1.3.0",
      "x-os-version": "14",
    });
    const loginRes = await login(email, FIXTURE_PASSWORD, loginHeaders);
    expect(loginRes.statusCode).toBe(200);
    rows = await deviceRows(userId);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.installationId === loginDevice)).toMatchObject({
      platform: "android",
      appVersion: "1.3.0",
      osVersion: "14",
    });

    // Within the hour, an authenticated request is a no-op (even with other versions).
    const before = await deviceRow(userId, installationId);
    if (!before) throw new Error("signup device row missing");
    const me = await call(signupBody.token, "GET", "/auth/me", {
      ...headers,
      "x-app-version": "9.9.9",
    });
    expect(me.statusCode).toBe(200);
    const unchanged = await deviceRow(userId, installationId);
    expect(unchanged?.lastSeenAt.getTime()).toBe(before.lastSeenAt.getTime());
    expect(unchanged?.appVersion).toBe("1.2.3");
    expect(await deviceRows(userId)).toHaveLength(2);

    // After an hour without being seen, the next authenticated request moves last_seen_at.
    await testApp.db
      .update(userDevices)
      .set({
        firstSeenAt: sql`now() - interval '3 hours'`,
        lastSeenAt: sql`now() - interval '2 hours'`,
      })
      .where(eq(userDevices.id, before.id));
    const aged = await deviceRow(userId, installationId);
    if (!aged) throw new Error("aged device row missing");
    const meAgain = await call(signupBody.token, "GET", "/auth/me", {
      ...headers,
      "x-app-version": "2.0.0+build.5",
      "x-os-version": "18.1",
    });
    expect(meAgain.statusCode).toBe(200);
    const moved = await deviceRow(userId, installationId);
    expect(moved?.lastSeenAt.getTime()).toBeGreaterThan(aged.lastSeenAt.getTime());
    expect(moved?.firstSeenAt.getTime()).toBe(aged.firstSeenAt.getTime());
    expect(moved).toMatchObject({ appVersion: "2.0.0+build.5", osVersion: "18.1" });

    // Absent headers never refuse the request and never create rows.
    const countBefore = (await deviceRows(userId)).length;
    expect((await call(signupBody.token, "GET", "/auth/me")).statusCode).toBe(200);
    expect((await deviceRows(userId)).length).toBe(countBefore);

    // Invalid installation id and invalid optional headers are ignored: the signup works and no
    // garbage row is written.
    const invalidEmail = uniqueEmail();
    const invalidRes = await signup(
      invalidEmail,
      deviceHeaders("not-a-uuid", {
        "x-app-platform": "windows",
        "x-app-version": "bad version!",
        "x-os-version": "x".repeat(33),
      }),
    );
    expect(invalidRes.statusCode).toBe(201);
    const invalidUser = authResponseSchema.parse(JSON.parse(invalidRes.body));
    expect(await deviceRows(invalidUser.user.id)).toEqual([]);

    // A valid installation id with invalid optional headers stores nulls, never the garbage.
    const optionalInstallation = randomUUID();
    const optionalRes = await login(
      email,
      FIXTURE_PASSWORD,
      deviceHeaders(optionalInstallation, {
        "x-app-platform": "windows",
        "x-app-version": "bad version!",
        "x-os-version": "x".repeat(33),
      }),
    );
    expect(optionalRes.statusCode).toBe(200);
    const optionalRow = await deviceRow(userId, optionalInstallation);
    expect(optionalRow).toMatchObject({
      installationId: optionalInstallation,
      platform: null,
      appVersion: null,
      osVersion: null,
    });

    // Invalid headers on an authenticated request also fail nothing and write nothing.
    const invalidDeviceRequest = await call(signupBody.token, "GET", "/auth/me", {
      "x-installation-id": "not-a-uuid",
      "x-app-platform": "windows",
      "x-app-version": "bad version!",
      "x-os-version": "x".repeat(33),
    });
    expect(invalidDeviceRequest.statusCode).toBe(200);
    expect((await deviceRows(userId)).length).toBe(countBefore + 1);
  });

  it("AC-17.1 caps an account at 10 installations seen in 90 days, ignores a new 11th and keeps updating existing rows", async () => {
    const account = await createUserWithSession(testApp.app, { role: "shipper" });
    const installations = Array.from({ length: RULES.DEVICE_MAX_PER_ACCOUNT + 1 }, () =>
      randomUUID(),
    );
    const kept = installations.slice(0, RULES.DEVICE_MAX_PER_ACCOUNT);
    const extra = installations[RULES.DEVICE_MAX_PER_ACCOUNT];
    if (extra === undefined) throw new Error("missing extra installation");

    for (const installationId of kept) {
      expect(
        (await call(account.token, "GET", "/auth/me", deviceHeaders(installationId))).statusCode,
      ).toBe(200);
    }
    // The 11th installation is ignored by an authenticated request and by login, without evicting.
    expect((await call(account.token, "GET", "/auth/me", deviceHeaders(extra))).statusCode).toBe(
      200,
    );
    expect((await login(account.email, FIXTURE_PASSWORD, deviceHeaders(extra))).statusCode).toBe(
      200,
    );
    let rows = await deviceRows(account.user.id);
    expect(rows).toHaveLength(RULES.DEVICE_MAX_PER_ACCOUNT);
    expect(rows.map((row) => row.installationId).sort()).toEqual([...kept].sort());

    // An existing installation still moves last_seen_at at the cap.
    const existing = rows[0];
    if (existing === undefined) throw new Error("missing device row");
    await testApp.db
      .update(userDevices)
      .set({
        firstSeenAt: sql`now() - interval '3 hours'`,
        lastSeenAt: sql`now() - interval '2 hours'`,
      })
      .where(eq(userDevices.id, existing.id));
    const before = existing.lastSeenAt.getTime();
    expect(
      (await login(account.email, FIXTURE_PASSWORD, deviceHeaders(existing.installationId)))
        .statusCode,
    ).toBe(200);
    rows = await deviceRows(account.user.id);
    expect(rows).toHaveLength(RULES.DEVICE_MAX_PER_ACCOUNT);
    const updated = rows.find((row) => row.id === existing.id);
    expect(updated?.lastSeenAt.getTime()).toBeGreaterThan(before);
  });
});

describe("banned installation (AC-17.2)", () => {
  it("AC-17.2 bans the installations seen on a banned account and refuses signup or login from them without revealing emails", async () => {
    const banned = await createUserWithSession(testApp.app, { role: "driver" });
    const bannedDevice = randomUUID();
    expect(
      (await call(banned.token, "GET", "/auth/me", deviceHeaders(bannedDevice))).statusCode,
    ).toBe(200);

    // A device seen more than 90 days ago does not enter banned_installations.
    const staleDevice = randomUUID();
    await testApp.db.insert(userDevices).values({
      userId: banned.user.id,
      installationId: staleDevice,
      platform: "web",
      firstSeenAt: sql`now() - interval '100 days'`,
      lastSeenAt: sql`now() - interval '100 days'`,
    });

    const admin = await createAdmin(testApp.app, "superadmin");
    const session = await loginAdmin(testApp.app, admin.admin);
    const bannedRes = await adminCall(session.token, "POST", `/admin/users/${banned.user.id}/ban`, {
      reason: "Fraude confirmada",
    });
    expect(bannedRes.statusCode).toBe(200);

    const bannedRows = await testApp.db
      .select()
      .from(bannedInstallations)
      .where(eq(bannedInstallations.sourceUserId, banned.user.id));
    expect(bannedRows.map((row) => row.installationId)).toEqual([bannedDevice]);

    // Signup from the banned device is refused, for a new email and for an existing one.
    const newEmail = uniqueEmail();
    expectApiError(await signup(newEmail, deviceHeaders(bannedDevice)), 403, "account_banned");
    expect(await testApp.db.select().from(users).where(eq(users.email, newEmail))).toEqual([]);

    const other = await createUserWithSession(testApp.app, { role: "shipper" });
    expectApiError(await signup(other.email, deviceHeaders(bannedDevice)), 403, "account_banned");

    // Login from the banned device keeps the neutral 401 for a wrong password or unknown email.
    expectApiError(
      await login(other.email, "wrong password", deviceHeaders(bannedDevice)),
      401,
      "invalid_credentials",
    );
    expectApiError(
      await login(uniqueEmail(), FIXTURE_PASSWORD, deviceHeaders(bannedDevice)),
      401,
      "invalid_credentials",
    );
    expectApiError(
      await login(other.email, FIXTURE_PASSWORD, deviceHeaders(bannedDevice)),
      403,
      "account_banned",
    );

    // Another person's installation still signs up and logs in.
    const otherDevice = randomUUID();
    const otherLogin = await login(other.email, FIXTURE_PASSWORD, deviceHeaders(otherDevice));
    expect(otherLogin.statusCode).toBe(200);
    const otherSignup = await signup(uniqueEmail(), deviceHeaders(otherDevice));
    expect(otherSignup.statusCode).toBe(201);
    const bannedForOther = await testApp.db
      .select()
      .from(bannedInstallations)
      .where(eq(bannedInstallations.installationId, otherDevice));
    expect(bannedForOther).toEqual([]);
  });

  it("AC-17.2 password reset confirm refuses a banned installation and rolls back the password change", async () => {
    const blockedOwner = await createUserWithSession(testApp.app, { role: "driver" });
    const bannedDevice = randomUUID();
    await testApp.db.insert(bannedInstallations).values({
      installationId: bannedDevice,
      sourceUserId: blockedOwner.user.id,
    });
    const victim = await createUserWithSession(testApp.app, { role: "driver" });
    const token = await issueEmailToken(testApp.app, victim.user.id, "password_reset");
    const newPassword = "a brand new password";

    const refused = await inject(testApp.app, {
      method: "POST",
      url: "/auth/password-reset/confirm",
      headers: deviceHeaders(bannedDevice),
      payload: { token, password: newPassword },
    });
    expectApiError(refused, 403, "account_banned");

    // Rolled back: the password, the session and the token stay as they were.
    expectApiError(await login(victim.email, newPassword, {}), 401, "invalid_credentials");
    expect((await login(victim.email, FIXTURE_PASSWORD, {})).statusCode).toBe(200);
    expect((await call(victim.token, "GET", "/auth/me")).statusCode).toBe(200);
    const accepted = await inject(testApp.app, {
      method: "POST",
      url: "/auth/password-reset/confirm",
      payload: { token, password: newPassword },
    });
    expect(accepted.statusCode).toBe(200);
  });

  it("AC-17.2 lets a superadmin lift a device ban, re-bans it on a later account ban, and logs both", async () => {
    const first = await createUserWithSession(testApp.app, { role: "driver" });
    const installationId = randomUUID();
    const shortId = installationId.slice(0, 8);
    expect(
      (await call(first.token, "GET", "/auth/me", deviceHeaders(installationId))).statusCode,
    ).toBe(200);

    const superadmin = await createAdmin(testApp.app, "superadmin");
    const superSession = await loginAdmin(testApp.app, superadmin.admin);
    const support = await createAdmin(testApp.app, "support");
    const supportSession = await loginAdmin(testApp.app, support.admin);

    const banned = await adminCall(
      superSession.token,
      "POST",
      `/admin/users/${first.user.id}/ban`,
      { reason: "Fraude confirmada" },
    );
    expect(banned.statusCode).toBe(200);

    const detailBefore = adminUserDetailResponseSchema.parse(
      JSON.parse(
        (await adminCall(superSession.token, "GET", `/admin/users/${first.user.id}`)).body,
      ),
    );
    expect(
      detailBefore.devices.find((device) => device.installationIdShort === shortId),
    ).toMatchObject({ banned: true });

    const forbidden = await adminCall(
      supportSession.token,
      "POST",
      `/admin/users/${first.user.id}/devices/${shortId}/unban`,
      { reason: "Engano" },
    );
    expectApiError(forbidden, 403, "admin_forbidden");

    const missingReason = await adminCall(
      superSession.token,
      "POST",
      `/admin/users/${first.user.id}/devices/${shortId}/unban`,
      {},
    );
    const body = expectApiError(missingReason, 400, "invalid_body");
    expect(body).toEqual({ code: "invalid_body", fields: ["reason"] });

    const unknownDevice = await adminCall(
      superSession.token,
      "POST",
      `/admin/users/${first.user.id}/devices/00000000/unban`,
      { reason: "Engano" },
    );
    expectApiError(unknownDevice, 404, "not_found");

    const lifted = await adminCall(
      superSession.token,
      "POST",
      `/admin/users/${first.user.id}/devices/${shortId}/unban`,
      { reason: "  Engano confirmado  " },
    );
    expect(lifted.statusCode).toBe(200);
    const liftedBody = adminUnbanDeviceResponseSchema.parse(JSON.parse(lifted.body));
    expect(liftedBody.liftedAt).toEqual(expect.any(String));

    const lifts = await testApp.db
      .select()
      .from(installationBanLifts)
      .where(eq(installationBanLifts.installationId, installationId));
    expect(lifts).toHaveLength(1);
    expect(lifts[0]).toMatchObject({
      installationId,
      liftedBy: superadmin.admin.id,
      reason: "Engano confirmado",
    });

    const audit = await testApp.db
      .select()
      .from(adminActions)
      .where(
        and(eq(adminActions.action, "unban_device"), eq(adminActions.targetId, first.user.id)),
      );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      adminId: superadmin.admin.id,
      targetType: "user",
      targetId: first.user.id,
      reason: "Engano confirmado",
      before: { installationIdShort: shortId, banned: true },
      after: { installationIdShort: shortId, banned: false, liftedAt: liftedBody.liftedAt },
    });
    expect(JSON.stringify(audit[0])).not.toContain(installationId);

    const detailAfterLift = adminUserDetailResponseSchema.parse(
      JSON.parse(
        (await adminCall(superSession.token, "GET", `/admin/users/${first.user.id}`)).body,
      ),
    );
    expect(
      detailAfterLift.devices.find((device) => device.installationIdShort === shortId),
    ).toMatchObject({ banned: false });

    // The device is accepted again for an existing account and for a new signup.
    const second = await createUserWithSession(testApp.app, { role: "shipper" });
    expect(
      (await login(second.email, FIXTURE_PASSWORD, deviceHeaders(installationId))).statusCode,
    ).toBe(200);
    expect((await signup(uniqueEmail(), deviceHeaders(installationId))).statusCode).toBe(201);

    // A later account ban inserts a new ban row and bans the device again.
    const bannedAgain = await adminCall(
      superSession.token,
      "POST",
      `/admin/users/${second.user.id}/ban`,
      { reason: "Nova fraude" },
    );
    expect(bannedAgain.statusCode).toBe(200);
    const rows = await testApp.db
      .select()
      .from(bannedInstallations)
      .where(eq(bannedInstallations.installationId, installationId));
    expect(rows).toHaveLength(2);

    const third = await createUserWithSession(testApp.app, { role: "driver" });
    expectApiError(
      await login(third.email, FIXTURE_PASSWORD, deviceHeaders(installationId)),
      403,
      "account_banned",
    );
    const detailAfterReban = adminUserDetailResponseSchema.parse(
      JSON.parse(
        (await adminCall(superSession.token, "GET", `/admin/users/${first.user.id}`)).body,
      ),
    );
    expect(
      detailAfterReban.devices.find((device) => device.installationIdShort === shortId),
    ).toMatchObject({ banned: true });
  });
});

describe("device panel, export and retention (AC-17.4)", () => {
  it("AC-17.4 shows devices in the panel (short id) and export, and the daily cleanup deletes the old device", async () => {
    const account = await createUserWithSession(testApp.app, { role: "driver" });
    const recentInstallation = randomUUID();
    await call(
      account.token,
      "GET",
      "/auth/me",
      deviceHeaders(recentInstallation, {
        "x-app-platform": "android",
        "x-app-version": "1.0.0",
        "x-os-version": "14",
      }),
    );
    const oldInstallation = randomUUID();
    await testApp.db.insert(userDevices).values({
      userId: account.user.id,
      installationId: oldInstallation,
      platform: "web",
      appVersion: "0.9.0",
      osVersion: "web",
      firstSeenAt: sql`now() - interval '100 days'`,
      lastSeenAt: sql`now() - interval '95 days'`,
    });

    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);

    const detailRes = await adminCall(session.token, "GET", `/admin/users/${account.user.id}`);
    expect(detailRes.statusCode).toBe(200);
    const detail = adminUserDetailResponseSchema.parse(JSON.parse(detailRes.body));
    expect(detail.devices).toHaveLength(2);
    expect(
      detail.devices.find(
        (device) => device.installationIdShort === recentInstallation.slice(0, 8),
      ),
    ).toMatchObject({
      installationIdShort: recentInstallation.slice(0, 8),
      platform: "android",
      osVersion: "14",
      appVersion: "1.0.0",
      banned: false,
      firstSeenAt: expect.any(String),
      lastSeenAt: expect.any(String),
    });
    expect(
      detail.devices.find((device) => device.installationIdShort === oldInstallation.slice(0, 8)),
    ).toMatchObject({
      platform: "web",
      osVersion: "web",
      appVersion: "0.9.0",
      banned: false,
    });
    expect(detailRes.body).not.toContain(recentInstallation);
    expect(detailRes.body).not.toContain(oldInstallation);

    const exportRes = await call(account.token, "GET", "/auth/account/export");
    expect(exportRes.statusCode).toBe(200);
    const exported = accountExportSchema.parse(JSON.parse(exportRes.body));
    expect(exported.devices).toHaveLength(2);
    expect(
      exported.devices.find((device) => device.installationId === recentInstallation),
    ).toMatchObject({
      installationId: recentInstallation,
      platform: "android",
      osVersion: "14",
      appVersion: "1.0.0",
      firstSeenAt: expect.any(String),
      lastSeenAt: expect.any(String),
    });
    expect(
      exported.devices.find((device) => device.installationId === oldInstallation),
    ).toMatchObject({
      platform: "web",
      osVersion: "web",
      appVersion: "0.9.0",
    });

    await testApp.app.get(DeviceService).purgeExpired();

    const left = await deviceRows(account.user.id);
    expect(left.map((row) => row.installationId)).toEqual([recentInstallation]);

    const detailAfter = adminUserDetailResponseSchema.parse(
      JSON.parse((await adminCall(session.token, "GET", `/admin/users/${account.user.id}`)).body),
    );
    expect(detailAfter.devices.map((device) => device.installationIdShort)).toEqual([
      recentInstallation.slice(0, 8),
    ]);
    const exportAfter = accountExportSchema.parse(
      JSON.parse((await call(account.token, "GET", "/auth/account/export")).body),
    );
    expect(exportAfter.devices.map((device) => device.installationId)).toEqual([
      recentInstallation,
    ]);
  });

  it("AC-17.4 limits the panel to the 20 most recently seen devices while the export stays complete", async () => {
    const account = await createUserWithSession(testApp.app, { role: "shipper" });
    const base = Date.now() - 60_000;
    const installations = Array.from({ length: 21 }, () => randomUUID());
    await testApp.db.insert(userDevices).values(
      installations.map((installationId, index) => ({
        userId: account.user.id,
        installationId,
        platform: "web" as const,
        firstSeenAt: new Date(base - index * 60_000),
        lastSeenAt: new Date(base - index * 60_000),
      })),
    );

    const admin = await createAdmin(testApp.app, "support");
    const session = await loginAdmin(testApp.app, admin.admin);
    const detailRes = await adminCall(session.token, "GET", `/admin/users/${account.user.id}`);
    expect(detailRes.statusCode).toBe(200);
    const detail = adminUserDetailResponseSchema.parse(JSON.parse(detailRes.body));
    expect(detail.devices).toHaveLength(20);
    expect(detail.devices.map((device) => device.installationIdShort)).not.toContain(
      installations[20]?.slice(0, 8),
    );
    expect(detail.devices.map((device) => device.installationIdShort).sort()).toEqual(
      installations
        .slice(0, 20)
        .map((id) => id.slice(0, 8))
        .sort(),
    );

    const exportRes = await call(account.token, "GET", "/auth/account/export");
    expect(exportRes.statusCode).toBe(200);
    const exported = accountExportSchema.parse(JSON.parse(exportRes.body));
    expect(exported.devices).toHaveLength(21);
    expect(exported.devices.map((device) => device.installationId).sort()).toEqual(
      [...installations].sort(),
    );
  });

  it("AC-17.4 account deletion removes the account's devices", async () => {
    const account = await createUserWithSession(testApp.app, { role: "shipper" });
    const installationId = randomUUID();
    expect(
      (await call(account.token, "GET", "/auth/me", deviceHeaders(installationId))).statusCode,
    ).toBe(200);
    expect((await deviceRows(account.user.id)).map((row) => row.installationId)).toEqual([
      installationId,
    ]);

    const deleted = await call(
      account.token,
      "POST",
      "/auth/account/delete",
      deviceHeaders(installationId),
      { password: FIXTURE_PASSWORD },
    );
    expect(deleted.statusCode).toBe(204);
    expect(await deviceRows(account.user.id)).toEqual([]);
  });
});
