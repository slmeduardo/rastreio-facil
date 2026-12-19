import { randomUUID } from "node:crypto";
import {
  accountExportSchema,
  adminUserDetailResponseSchema,
  authResponseSchema,
  CURRENT_TERMS_VERSION,
} from "@rastreio/shared";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bannedInstallations, userDevices, users } from "../db/schema.js";
import { createAdmin, loginAdmin } from "../test/admin-fixtures.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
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
