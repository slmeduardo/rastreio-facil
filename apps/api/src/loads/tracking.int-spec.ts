import {
  CURRENT_TRACKING_CONSENT_VERSION,
  type LoadTracking,
  TRACKING_BATCH_MAX_POINTS,
} from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { THROTTLE_RULES } from "../auth/auth.constants.js";
import { loads, trackingPoints } from "../db/schema.js";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
  seedThrottle,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { TRACKING_POINT_STEP_MS } from "./tracking-limits.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

function call(token: string, method: "GET" | "POST", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const start = (token: string, id: string, consentVersion = CURRENT_TRACKING_CONSENT_VERSION) =>
  call(token, "POST", `/driver/loads/${id}/tracking`, { consentVersion });
const send = (token: string, id: string, points: object[]) =>
  call(token, "POST", `/driver/loads/${id}/points`, { points });
const view = (token: string, id: string) => call(token, "GET", `/loads/${id}/tracking`);
const point = (offsetMs = 0) => ({
  recordedAt: new Date(Date.now() + offsetMs).toISOString(),
  lat: -23.55,
  lng: -46.63,
});
const stored = (loadId: string) =>
  testApp.db
    .select()
    .from(trackingPoints)
    .where(eq(trackingPoints.loadId, loadId))
    .orderBy(trackingPoints.recordedAt);
const roundedTime = (iso: string) =>
  Math.floor(Date.parse(iso) / TRACKING_POINT_STEP_MS) * TRACKING_POINT_STEP_MS;

async function linkedLoad() {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const id = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "linked",
  });
  return { shipper, driver, id };
}

describe("tracking (rules 6.1 to 6.3)", () => {
  it("starts only for the linked driver with the current consent, once", async () => {
    const { driver, id } = await linkedLoad();
    const other = await newUser("driver");

    expectApiError(await start(other.token, id), 404, "not_found");
    expectApiError(await start(driver.token, id, "old"), 409, "consent_outdated");
    expectApiError(await send(driver.token, id, [point()]), 404, "not_found");
    expect((await start(driver.token, id)).statusCode).toBe(200);
    const [first] = await testApp.db.select().from(loads).where(eq(loads.id, id));
    expect(first?.trackingConsentVersion).toBe(CURRENT_TRACKING_CONSENT_VERSION);
    expect(first?.trackingConsentAt).toEqual(first?.trackingStartedAt);
    expect((await start(driver.token, id)).statusCode).toBe(200);
    const [again] = await testApp.db.select().from(loads).where(eq(loads.id, id));
    expect(again).toEqual(first);
    await expect(
      testApp.db.update(loads).set({ trackingConsentVersion: "x" }).where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_tracking_consent_immutable" } });
  });

  it("stores points of the linked driver only, idempotently and within the period", async () => {
    const { shipper, driver, id } = await linkedLoad();
    await start(driver.token, id);
    const other = await newUser("driver");
    const batch = [point(-60_000), point()];

    expectApiError(await send(other.token, id, batch), 404, "not_found");
    expectApiError(await send(shipper.token, id, batch), 403, "forbidden");
    expect(await stored(id)).toHaveLength(0);

    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await send(driver.token, id, batch);
      expect(res.json()).toEqual({ accepted: 2, ignored: 0 });
    }
    // Before the start (the load started now) and in the future.
    const outside = await send(driver.token, id, [point(-3_600_000), point(3_600_000)]);
    expect(outside.json()).toEqual({ accepted: 0, ignored: 2 });
    expect(await stored(id)).toHaveLength(2);
  });

  it("AC-22.1 stores at most one point every 10 s, rounded down, and resending stores nothing", async () => {
    const { driver, id } = await linkedLoad();
    await start(driver.token, id);
    // 30 points 1 s apart starting on a 10 s boundary: only the 3 rounded steps fit.
    const base = Math.floor(Date.now() / TRACKING_POINT_STEP_MS) * TRACKING_POINT_STEP_MS - 30_000;
    const batch = Array.from({ length: 30 }, (_, index) => ({
      recordedAt: new Date(base + index * 1_000).toISOString(),
      lat: -23.55 + index * 0.0001,
      lng: -46.63,
    }));

    const first = await send(driver.token, id, batch);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ accepted: 30, ignored: 0 });
    const points = await stored(id);
    expect(points).toHaveLength(3);
    expect(points.map((point) => point.recordedAt.getTime())).toEqual([
      base,
      base + TRACKING_POINT_STEP_MS,
      base + 2 * TRACKING_POINT_STEP_MS,
    ]);
    for (const point of points) {
      expect(point.recordedAt.getTime() % TRACKING_POINT_STEP_MS).toBe(0);
    }

    const again = await send(driver.token, id, batch);
    expect(again.json()).toEqual({ accepted: 30, ignored: 0 });
    const after = await stored(id);
    expect(after.map((point) => point.recordedAt.getTime())).toEqual(
      points.map((point) => point.recordedAt.getTime()),
    );
    expect(after.map((point) => point.lat)).toEqual(points.map((point) => point.lat));
  });

  it("shows the route to the owning shipper only, and only during tracking", async () => {
    const { shipper, driver, id } = await linkedLoad();
    const other = await newUser("shipper");
    expectApiError(await view(shipper.token, id), 404, "not_found");
    await start(driver.token, id);
    const batch = [point(), point(-60_000)];
    await send(driver.token, id, batch);

    const res = await view(shipper.token, id);

    expect(res.statusCode).toBe(200);
    const body = res.json<LoadTracking>();
    expect(body.lastSignalAt).toBe(new Date(roundedTime(batch[0]?.recordedAt ?? "")).toISOString());
    expect(body.points).toEqual(
      [batch[1], batch[0]].map((sent) => ({
        ...sent,
        recordedAt: new Date(roundedTime(sent?.recordedAt ?? "")).toISOString(),
      })),
    );
    expectApiError(await view(other.token, id), 404, "not_found");
    expectApiError(await view(driver.token, id), 403, "forbidden");

    // Test database only: the guards allow `unproven_delivery` days later.
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(loads)
        .set({ status: "closed", outcome: "unproven_delivery", closedAt: new Date() })
        .where(eq(loads.id, id));
    });
    expectApiError(await view(shipper.token, id), 404, "not_found");
    expectApiError(await send(driver.token, id, [point()]), 404, "not_found");
  });

  it("limits the payload and the rate, without echoing coordinates", async () => {
    const { driver, id } = await linkedLoad();
    await start(driver.token, id);

    const invalid = await send(driver.token, id, [{ ...point(), lat: 91.234567 }]);
    expectApiError(invalid, 400, "invalid_body");
    expect(invalid.body).not.toContain("91.234567");
    const tooMany = Array.from({ length: TRACKING_BATCH_MAX_POINTS + 1 }, () => point());
    expectApiError(await send(driver.token, id, tooMany), 400, "invalid_body");
    const huge = [{ ...point(), padding: "x".repeat(128 * 1024) }];
    expectApiError(await send(driver.token, id, huge), 413, "payload_too_large");

    const { limit } = THROTTLE_RULES.tracking_points_email;
    await seedThrottle(testApp.db, "tracking_points_email", { email: driver.email }, limit);
    expectApiError(await send(driver.token, id, [point()]), 429, "too_many_attempts");
    expect(await stored(id)).toHaveLength(0);
  });
});
