import { randomInt, randomUUID } from "node:crypto";
import {
  accountExportSchema,
  CODE_ALPHABET,
  CURRENT_TERMS_VERSION,
  CURRENT_TRACKING_CONSENT_VERSION,
  type ExportedLoad,
  isValidCpf,
  type LoadPlace,
  RULES,
  type SendPointsResponse,
} from "@rastreio/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCodes, shipperCreditEntries, termsAcceptances, users } from "../db/schema.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { THROTTLE_RULES } from "./auth.constants.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const OLD_DROPOFF: LoadPlace = { address: "Rua B, 2", lat: -22.9, lng: -43.2 };
const NEW_DROPOFF: LoadPlace = { address: "Rua C, 3", lat: -22.95, lng: -43.25 };

function call(token: string, method: "GET" | "POST" | "PATCH", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

function randomCode(): string {
  return Array.from({ length: RULES.CODE_LENGTH }, () =>
    CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length)),
  ).join("");
}

function syntheticCpf(): string {
  const base = String(randomInt(100_000_000, 999_999_999));
  for (let tail = 0; tail < 100; tail++) {
    const cpf = base + String(tail).padStart(2, "0");
    if (isValidCpf(cpf)) return cpf;
  }
  throw new Error("no check digits");
}

function fullLoad(load: ExportedLoad | undefined) {
  if (load === undefined || !("status" in load)) throw new Error("expected a full load");
  return load;
}

/** A shipper and a driver with one closed load between them, money, wallet and consent history. */
async function accountWithHistory() {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const shipperName = "Embarcador Alfa";
  const driverName = "Motorista Beta";
  await testApp.db.update(users).set({ name: shipperName }).where(eq(users.id, shipper.user.id));
  await testApp.db.update(users).set({ name: driverName }).where(eq(users.id, driver.user.id));
  await testApp.db.insert(termsAcceptances).values([
    { userId: shipper.user.id, termsVersion: CURRENT_TERMS_VERSION },
    { userId: driver.user.id, termsVersion: CURRENT_TERMS_VERSION },
  ]);

  const loadId = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    status: "paid",
  });
  const code = randomCode();
  await testApp.db.insert(loadCodes).values({
    loadId,
    code,
    expiresAt: sql`now() + interval '1 day'`,
  });
  expect((await call(driver.token, "POST", "/driver/load", { code })).statusCode).toBe(200);
  expect(
    (
      await call(shipper.token, "PATCH", `/loads/${loadId}/addresses`, {
        dropoff: NEW_DROPOFF,
      })
    ).statusCode,
  ).toBe(200);
  expect(
    (
      await call(driver.token, "POST", `/driver/loads/${loadId}/tracking`, {
        consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
      })
    ).statusCode,
  ).toBe(200);
  const sentPoints = await call(driver.token, "POST", `/driver/loads/${loadId}/points`, {
    points: [{ recordedAt: new Date().toISOString(), lat: -22.9, lng: -43.2 }],
  });
  expect(sentPoints.statusCode).toBe(200);
  expect(sentPoints.json<SendPointsResponse>().accepted).toBe(1);
  expect(
    (
      await call(driver.token, "POST", `/driver/loads/${loadId}/receipt`, {
        takenAt: new Date().toISOString(),
        lat: NEW_DROPOFF.lat,
        lng: NEW_DROPOFF.lng,
        photoBase64: JPEG,
      })
    ).statusCode,
  ).toBe(200);

  // Shipper credit from a cancelled load.
  const cancelledLoadId = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    status: "closed",
  });
  await testApp.db.insert(shipperCreditEntries).values({
    shipperId: shipper.user.id,
    loadId: cancelledLoadId,
    kind: "cancelled",
    amountCents: RULES.LOAD_PRICE_CENTS,
  });

  // Driver wallet: verify the email, set the Pix key, release the hold and withdraw once.
  await testApp.db
    .update(users)
    .set({ emailVerifiedAt: sql`now()` })
    .where(eq(users.id, driver.user.id));
  const pixKey = await call(driver.token, "POST", "/driver/wallet/pix-key", {
    password: FIXTURE_PASSWORD,
    cpf: syntheticCpf(),
    pixKeyType: "email",
    pixKey: "motorista@example.com",
  });
  expect(pixKey.statusCode).toBe(200);
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.execute(
      sql`update driver_wallet_entries set available_at = now() - interval '1 minute' where driver_id = ${driver.user.id}`,
    );
    await tx.execute(
      sql`update driver_payout_profiles set pix_key_changed_at = now() - interval '25 hours' where driver_id = ${driver.user.id}`,
    );
  });
  const withdrawn = await call(driver.token, "POST", "/driver/wallet/withdrawals", {
    requestId: randomUUID(),
    amountCents: 700,
    feeCents: 100,
  });
  expect(withdrawn.statusCode).toBe(200);

  return { shipper, driver, shipperName, driverName, loadId, cancelledLoadId };
}

describe("GET /auth/account/export (rule 13)", () => {
  it("AC-10.1 exports only the account's own data for shipper and driver", async () => {
    const { shipper, driver, shipperName, driverName, loadId, cancelledLoadId } =
      await accountWithHistory();

    const shipperRes = await call(shipper.token, "GET", "/auth/account/export");
    expect(shipperRes.statusCode).toBe(200);
    expect(shipperRes.headers["cache-control"]).toBe("no-store");
    const shipperExport = accountExportSchema.parse(shipperRes.json());

    expect(shipperExport.account).toMatchObject({
      id: shipper.user.id,
      role: "shipper",
      name: shipperName,
      email: shipper.email,
      emailVerifiedAt: null,
      notifyByEmail: true,
    });
    // The shipper export never carries the driver's tracking consent (part 22).
    expect(shipperExport.consents).toEqual([
      expect.objectContaining({ kind: "terms", version: CURRENT_TERMS_VERSION }),
    ]);
    const shipperLoad = fullLoad(shipperExport.loads.find((load) => load.id === loadId));
    expect(shipperLoad).toMatchObject({
      id: loadId,
      status: "closed",
      outcome: "completed",
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: NEW_DROPOFF,
      priceCents: RULES.LOAD_PRICE_CENTS,
      closedBy: "receipt",
      receipt: { lat: NEW_DROPOFF.lat, lng: NEW_DROPOFF.lng, photoDeletedAt: null },
      addressEdits: [
        {
          field: "dropoff",
          from: OLD_DROPOFF,
          to: NEW_DROPOFF,
          at: expect.any(String),
        },
      ],
    });
    expect(shipperLoad.closedAt).not.toBeNull();
    expect(shipperLoad.trackingStartedAt).not.toBeNull();
    expect(shipperLoad.receipt?.takenAt).toEqual(expect.any(String));
    expect("points" in shipperLoad).toBe(false);
    expect(shipperExport.loads.some((load) => load.id === cancelledLoadId)).toBe(true);
    expect(shipperExport.payments).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          loadId,
          amountCents: RULES.LOAD_PRICE_CENTS,
          status: "paid",
          paidAt: expect.any(String),
        }),
      ]),
    );
    expect(shipperExport.credits).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          amountCents: RULES.LOAD_PRICE_CENTS,
          reason: "cancelled",
          at: expect.any(String),
        }),
      ]),
    );
    expect(shipperExport.wallet).toBeUndefined();

    const driverRes = await call(driver.token, "GET", "/auth/account/export");
    expect(driverRes.statusCode).toBe(200);
    expect(driverRes.headers["cache-control"]).toBe("no-store");
    const driverExport = accountExportSchema.parse(driverRes.json());

    expect(driverExport.account).toMatchObject({
      id: driver.user.id,
      role: "driver",
      name: driverName,
      email: driver.email,
      emailVerifiedAt: expect.any(String),
      notifyByEmail: true,
    });
    expect(driverExport.consents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "terms", version: CURRENT_TERMS_VERSION }),
        expect.objectContaining({
          kind: "tracking",
          version: CURRENT_TRACKING_CONSENT_VERSION,
        }),
      ]),
    );
    const driverLoad = fullLoad(driverExport.loads.find((load) => load.id === loadId));
    expect(driverLoad).toMatchObject({
      id: loadId,
      status: "closed",
      outcome: "completed",
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: NEW_DROPOFF,
      closedBy: "receipt",
      receipt: { lat: NEW_DROPOFF.lat, lng: NEW_DROPOFF.lng, photoDeletedAt: null },
      addressEdits: [
        {
          field: "dropoff",
          from: OLD_DROPOFF,
          to: NEW_DROPOFF,
          at: expect.any(String),
        },
      ],
      points: [expect.objectContaining({ lat: -22.9, lng: -43.2 })],
    });
    expect(driverExport.payments).toBeUndefined();
    expect(driverExport.credits).toBeUndefined();
    expect(driverExport.wallet?.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "reward", amountCents: RULES.DRIVER_REWARD_CENTS }),
        expect.objectContaining({ kind: "withdrawal", amountCents: -700 }),
      ]),
    );
    expect(driverExport.wallet?.withdrawals).toEqual([
      expect.objectContaining({ amountCents: 700, status: "paid", at: expect.any(String) }),
    ]);

    const shipperText = JSON.stringify(shipperExport);
    for (const secret of [
      shipper.user.passwordHash,
      shipper.token,
      shipper.tokenHash,
      driver.user.passwordHash,
      driver.token,
      driver.tokenHash,
      driver.email,
      driverName,
      driver.user.id,
    ]) {
      expect(shipperText).not.toContain(secret);
    }
    expect(shipperText).not.toContain("photoBase64");

    const driverText = JSON.stringify(driverExport);
    for (const secret of [
      driver.user.passwordHash,
      driver.token,
      driver.tokenHash,
      shipper.user.passwordHash,
      shipper.token,
      shipper.tokenHash,
      shipper.email,
      shipperName,
      shipper.user.id,
    ]) {
      expect(driverText).not.toContain(secret);
    }
    expect(driverText).not.toContain("photoBase64");
  });

  it("includes the e-mail notification preference in the exported account", async () => {
    const shipper = await newUser("shipper");
    const updated = await call(shipper.token, "PATCH", "/auth/account/notifications", {
      notifyByEmail: false,
    });
    expect(updated.statusCode).toBe(200);

    const response = await call(shipper.token, "GET", "/auth/account/export");
    expect(response.statusCode).toBe(200);
    const parsed = accountExportSchema.parse(response.json());
    expect(parsed.account.notifyByEmail).toBe(false);
  });

  it("AC-10.1 gives a released driver the load but never the next driver's receipt or points", async () => {
    const shipper = await newUser("shipper");
    const released = await newUser("driver");
    const next = await newUser("driver");
    const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
    const firstCode = randomCode();
    await testApp.db.insert(loadCodes).values({
      loadId,
      code: firstCode,
      expiresAt: sql`now() + interval '1 day'`,
    });
    expect(
      (await call(released.token, "POST", "/driver/load", { code: firstCode })).statusCode,
    ).toBe(200);
    expect((await call(shipper.token, "POST", `/loads/${loadId}/release-driver`)).statusCode).toBe(
      200,
    );
    const [active] = await testApp.db
      .select({ code: loadCodes.code })
      .from(loadCodes)
      .where(and(eq(loadCodes.loadId, loadId), eq(loadCodes.status, "active")));
    if (!active) throw new Error("no new code after the release");
    expect((await call(next.token, "POST", "/driver/load", { code: active.code })).statusCode).toBe(
      200,
    );
    expect(
      (
        await call(next.token, "POST", `/driver/loads/${loadId}/tracking`, {
          consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
        })
      ).statusCode,
    ).toBe(200);
    const nextPoint = { recordedAt: new Date().toISOString(), lat: -22.91, lng: -43.21 };
    expect(
      (await call(next.token, "POST", `/driver/loads/${loadId}/points`, { points: [nextPoint] }))
        .statusCode,
    ).toBe(200);
    expect(
      (
        await call(next.token, "POST", `/driver/loads/${loadId}/receipt`, {
          takenAt: new Date().toISOString(),
          lat: OLD_DROPOFF.lat,
          lng: OLD_DROPOFF.lng,
          photoBase64: JPEG,
        })
      ).statusCode,
    ).toBe(200);

    const response = await call(released.token, "GET", "/auth/account/export");
    expect(response.statusCode).toBe(200);
    const data = accountExportSchema.parse(response.json());
    const load = data.loads.find(({ id }) => id === loadId);
    expect(load).toEqual({
      id: loadId,
      linkedAt: expect.any(String),
      releasedAt: expect.any(String),
    });
    expect(data.consents.some((consent) => consent.kind === "tracking")).toBe(false);
    expect(JSON.stringify(data)).not.toContain(next.user.email);

    const own = accountExportSchema.parse(
      (await call(next.token, "GET", "/auth/account/export")).json(),
    );
    const driven = fullLoad(own.loads.find(({ id }) => id === loadId));
    expect(driven.receipt).not.toBeNull();
    expect(driven.points).toHaveLength(1);
  });

  it("AC-22.4 exports a load the driver gave up with only id and dates", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
    const code = randomCode();
    await testApp.db.insert(loadCodes).values({
      loadId,
      code,
      expiresAt: sql`now() + interval '1 day'`,
    });
    expect((await call(driver.token, "POST", "/driver/load", { code })).statusCode).toBe(200);
    expect((await call(driver.token, "POST", `/driver/loads/${loadId}/withdraw`)).statusCode).toBe(
      200,
    );
    expect(
      (
        await call(shipper.token, "PATCH", `/loads/${loadId}/addresses`, {
          dropoff: NEW_DROPOFF,
        })
      ).statusCode,
    ).toBe(200);

    const exportRes = await call(driver.token, "GET", "/auth/account/export");
    expect(exportRes.statusCode).toBe(200);
    const data = accountExportSchema.parse(exportRes.json());
    const load = data.loads.find(({ id }) => id === loadId);
    expect(Object.keys(load ?? {}).sort()).toEqual(["id", "linkedAt", "releasedAt"]);
    expect(JSON.stringify(data)).not.toContain(NEW_DROPOFF.address);
  });

  it("AC-22.4 exports a released load with only id and dates, hides the next driver's consent and keeps the release address in lastResult", async () => {
    const shipper = await newUser("shipper");
    const released = await newUser("driver");
    const next = await newUser("driver");
    const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
    const firstCode = randomCode();
    await testApp.db.insert(loadCodes).values({
      loadId,
      code: firstCode,
      expiresAt: sql`now() + interval '1 day'`,
    });
    expect(
      (await call(released.token, "POST", "/driver/load", { code: firstCode })).statusCode,
    ).toBe(200);
    expect((await call(shipper.token, "POST", `/loads/${loadId}/release-driver`)).statusCode).toBe(
      200,
    );
    const [releaseCode] = await testApp.db
      .select({
        usedAt: loadCodes.usedAt,
        revokedAt: loadCodes.revokedAt,
      })
      .from(loadCodes)
      .where(and(eq(loadCodes.loadId, loadId), eq(loadCodes.usedBy, released.user.id)));
    if (!releaseCode?.usedAt || !releaseCode.revokedAt) {
      throw new Error("released code without dates");
    }

    // Two dropoff corrections after the release: the first one's fromAddress is what the released
    // driver saw; the current load address is the second one.
    const secondDropoff: LoadPlace = { address: "Rua D, 4", lat: -22.99, lng: -43.29 };
    expect(
      (
        await call(shipper.token, "PATCH", `/loads/${loadId}/addresses`, {
          dropoff: NEW_DROPOFF,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await call(shipper.token, "PATCH", `/loads/${loadId}/addresses`, {
          dropoff: secondDropoff,
        })
      ).statusCode,
    ).toBe(200);

    const [activeCode] = await testApp.db
      .select({ code: loadCodes.code })
      .from(loadCodes)
      .where(and(eq(loadCodes.loadId, loadId), eq(loadCodes.status, "active")));
    if (!activeCode) throw new Error("no new code after the release");
    expect(
      (await call(next.token, "POST", "/driver/load", { code: activeCode.code })).statusCode,
    ).toBe(200);
    expect(
      (
        await call(next.token, "POST", `/driver/loads/${loadId}/tracking`, {
          consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
        })
      ).statusCode,
    ).toBe(200);

    const exportRes = await call(released.token, "GET", "/auth/account/export");
    expect(exportRes.statusCode).toBe(200);
    const data = accountExportSchema.parse(exportRes.json());
    const load = data.loads.find(({ id }) => id === loadId);
    expect(load).toEqual({
      id: loadId,
      linkedAt: releaseCode.usedAt.toISOString(),
      releasedAt: releaseCode.revokedAt.toISOString(),
    });
    expect(data.consents.some((consent) => consent.kind === "tracking")).toBe(false);
    const exportedText = JSON.stringify(data);
    for (const secret of [
      OLD_DROPOFF.address,
      NEW_DROPOFF.address,
      secondDropoff.address,
      next.user.email,
      shipper.email,
    ]) {
      expect(exportedText).not.toContain(secret);
    }

    const activeRes = await call(released.token, "GET", "/driver/load");
    expect(activeRes.statusCode).toBe(200);
    const active = activeRes.json<{
      load: null;
      lastResult?: { loadId: string; outcome: string; dropoffAddress: string };
    }>();
    expect(active.load).toBeNull();
    expect(active.lastResult).toMatchObject({
      loadId,
      outcome: "released",
      dropoffAddress: OLD_DROPOFF.address,
    });

    const shipperExport = accountExportSchema.parse(
      (await call(shipper.token, "GET", "/auth/account/export")).json(),
    );
    expect(shipperExport.consents.some((consent) => consent.kind === "tracking")).toBe(false);
  });

  it("AC-10.2 refuses the 6th export in an hour with 429 and Retry-After", async () => {
    expect(THROTTLE_RULES.export_account_email).toMatchObject({ limit: 5, windowMinutes: 60 });
    const shipper = await newUser("shipper");
    for (let i = 0; i < 5; i += 1) {
      expect((await call(shipper.token, "GET", "/auth/account/export")).statusCode).toBe(200);
    }

    const res = await call(shipper.token, "GET", "/auth/account/export");

    expectApiError(res, 429, "too_many_attempts");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("answers 401 unauthorized without a session", async () => {
    const res = await inject(testApp.app, {
      method: "GET",
      url: "/auth/account/export",
    });
    expectApiError(res, 401, "unauthorized");
  });
});
