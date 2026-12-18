import {
  CURRENT_TRACKING_CONSENT_VERSION,
  distanceMeters,
  type Load,
  type LoadList,
  type LoadTracking,
  type Position,
  RULES,
} from "@rastreio/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { trackingPoints } from "../db/schema.js";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const MIN = 60_000;
const DROPOFF: Position = { lat: -22.9, lng: -43.2 };

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

function call(token: string, method: "GET" | "POST", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const view = (token: string, id: string) => call(token, "GET", `/loads/${id}/tracking`);
const detail = (token: string, id: string) => call(token, "GET", `/loads/${id}`);

async function listLoads(token: string): Promise<Load[]> {
  const res = await call(token, "GET", "/loads");
  expect(res.statusCode).toBe(200);
  return res.json<LoadList>().loads;
}

/** A tracking load whose tracking started one hour ago (the fixture clock). */
async function trackingLoad() {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const id = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "tracking",
  });
  return { shipper, driver, id };
}

interface TestPoint {
  at: Date;
  lat: number;
  lng: number;
}

async function addPoints(loadId: string, points: TestPoint[]): Promise<void> {
  await testApp.db
    .insert(trackingPoints)
    .values(
      points.map((point) => ({ loadId, recordedAt: point.at, lat: point.lat, lng: point.lng })),
    );
}

const expectedKm = (position: Position) => Math.round(distanceMeters(position, DROPOFF) / 100) / 10;

describe("live numbers (AC-04.12)", () => {
  it("AC-04.12 returns the latest signal, straight-line km and coverage in the view and in the load summary", async () => {
    const { shipper, id } = await trackingLoad();
    const base = Date.now();
    const lastAt = new Date(base - 5 * MIN);
    const lastPosition = { lat: -23.0, lng: -43.5 };
    await addPoints(id, [
      { at: new Date(base - 50 * MIN), lat: -23.5, lng: -44.0 },
      { at: new Date(base - 40 * MIN), lat: -23.4, lng: -43.9 },
      { at: new Date(base - 30 * MIN), lat: -23.3, lng: -43.8 },
      { at: new Date(base - 20 * MIN), lat: -23.2, lng: -43.7 },
      { at: lastAt, ...lastPosition },
    ]);

    const res = await view(shipper.token, id);
    expect(res.statusCode).toBe(200);
    const tracking = res.json<LoadTracking>();
    expect(tracking.lastSignalAt).toBe(lastAt.toISOString());
    expect(tracking.remainingKm).toBe(expectedKm(lastPosition));
    expect(Number.isInteger(tracking.coveragePercent)).toBe(true);
    expect(tracking.coveragePercent).toBe(100);
    expect(tracking.quietSince).toBeNull();
    expect(tracking.stoppedSince).toBeNull();

    const live = {
      remainingKm: tracking.remainingKm,
      coveragePercent: tracking.coveragePercent,
      lastSignalAt: tracking.lastSignalAt,
      quietSince: tracking.quietSince,
      stoppedSince: tracking.stoppedSince,
    };
    expect((await detail(shipper.token, id)).json<Load>().live).toEqual(live);
    expect((await listLoads(shipper.token)).find((load) => load.id === id)?.live).toEqual(live);
  });

  it("AC-04.12 computes live coverage with the shared rule as a whole percent", async () => {
    const { shipper, id } = await trackingLoad();
    const base = Date.now();
    await addPoints(id, [
      { at: new Date(base - 50 * MIN), lat: -23.0, lng: -44.0 },
      { at: new Date(base - 10 * MIN), lat: -20.0, lng: -40.0 },
    ]);

    const tracking = (await view(shipper.token, id)).json<LoadTracking>();
    expect(Number.isInteger(tracking.coveragePercent)).toBe(true);
    expect(tracking.coveragePercent).toBeGreaterThanOrEqual(0);
    expect(tracking.coveragePercent).toBeLessThan(100);
  });

  it("AC-04.12 reports quietSince from the newest point or the start, and null when the signal is fresh", async () => {
    const quietMinutes = RULES.SIGNAL_QUIET_MINUTES;

    const { shipper: quietShipper, id: quietId } = await trackingLoad();
    const oldPointAt = new Date(Date.now() - (quietMinutes + 1) * MIN);
    await addPoints(quietId, [{ at: oldPointAt, lat: -23.0, lng: -43.5 }]);
    const quietTracking = (await view(quietShipper.token, quietId)).json<LoadTracking>();
    expect(quietTracking.lastSignalAt).toBe(oldPointAt.toISOString());
    expect(quietTracking.quietSince).toBe(oldPointAt.toISOString());
    expect((await detail(quietShipper.token, quietId)).json<Load>().live?.quietSince).toBe(
      oldPointAt.toISOString(),
    );

    const { shipper: oldStartShipper, id: oldStartId } = await trackingLoad();
    const oldStartTracking = (await view(oldStartShipper.token, oldStartId)).json<LoadTracking>();
    expect(oldStartTracking.lastSignalAt).toBeNull();
    expect(oldStartTracking.remainingKm).toBeNull();
    expect(oldStartTracking.quietSince).toBe(oldStartTracking.startedAt);
    expect(Number.isInteger(oldStartTracking.coveragePercent)).toBe(true);
    expect(oldStartTracking.coveragePercent).toBeGreaterThanOrEqual(0);
    expect(oldStartTracking.coveragePercent).toBeLessThanOrEqual(100);
    expect((await detail(oldStartShipper.token, oldStartId)).json<Load>().live).toMatchObject({
      lastSignalAt: null,
      remainingKm: null,
      quietSince: oldStartTracking.startedAt,
    });

    const freshShipper = await newUser("shipper");
    const freshDriver = await newUser("driver");
    const freshId = await insertLoad(testApp.db, {
      shipperId: freshShipper.user.id,
      driverId: freshDriver.user.id,
      status: "linked",
    });
    const started = await call(freshDriver.token, "POST", `/driver/loads/${freshId}/tracking`, {
      consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
    });
    expect(started.statusCode).toBe(200);
    const freshTracking = (await view(freshShipper.token, freshId)).json<LoadTracking>();
    expect(freshTracking.lastSignalAt).toBeNull();
    expect(freshTracking.remainingKm).toBeNull();
    expect(freshTracking.quietSince).toBeNull();
  });

  it("AC-04.12 reports stoppedSince from the start of the final run within 300 m that lasts SIGNAL_QUIET_MINUTES", async () => {
    const { shipper, id } = await trackingLoad();
    const base = Date.now();
    const stopStartAt = new Date(base - 20 * MIN);
    await addPoints(id, [
      { at: new Date(base - 45 * MIN), lat: -23.0, lng: -44.0 },
      { at: stopStartAt, lat: -23.0, lng: -43.2 },
      { at: new Date(base - 10 * MIN), lat: -23.0005, lng: -43.2005 },
      { at: new Date(base - 2 * MIN), lat: -23.001, lng: -43.201 },
    ]);

    const tracking = (await view(shipper.token, id)).json<LoadTracking>();
    expect(tracking.quietSince).toBeNull();
    expect(tracking.stoppedSince).toBe(stopStartAt.toISOString());
    expect((await detail(shipper.token, id)).json<Load>().live?.stoppedSince).toBe(
      stopStartAt.toISOString(),
    );

    const { shipper: shortShipper, id: shortId } = await trackingLoad();
    const shortBase = Date.now();
    await addPoints(shortId, [
      { at: new Date(shortBase - 40 * MIN), lat: -23.0, lng: -44.0 },
      { at: new Date(shortBase - 9 * MIN), lat: -23.0, lng: -43.2 },
      { at: new Date(shortBase - 1 * MIN), lat: -23.001, lng: -43.201 },
    ]);
    const shortTracking = (await view(shortShipper.token, shortId)).json<LoadTracking>();
    expect(shortTracking.stoppedSince).toBeNull();
  });

  it("AC-04.12 hides live outside tracking and after closing, and returns 404 to another account", async () => {
    const shipper = await newUser("shipper");
    const other = await newUser("shipper");
    const firstDriver = await newUser("driver");
    const secondDriver = await newUser("driver");
    const paidId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const linkedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: firstDriver.user.id,
      status: "linked",
    });
    const closedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "closed",
    });
    const trackingId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: secondDriver.user.id,
      status: "tracking",
    });
    const pointAt = new Date(Date.now() - 2 * MIN);
    await addPoints(trackingId, [{ at: pointAt, lat: -23.0, lng: -43.5 }]);

    for (const id of [paidId, linkedId, closedId]) {
      expect((await detail(shipper.token, id)).json<Load>().live).toBeNull();
    }
    const beforeList = await listLoads(shipper.token);
    for (const id of [paidId, linkedId, closedId]) {
      expect(beforeList.find((load) => load.id === id)?.live).toBeNull();
    }

    const tracked = (await detail(shipper.token, trackingId)).json<Load>();
    expect(tracked.live).toMatchObject({
      lastSignalAt: pointAt.toISOString(),
      quietSince: null,
      stoppedSince: null,
    });
    expectApiError(await view(other.token, trackingId), 404, "not_found");

    const closeRes = await call(shipper.token, "POST", `/loads/${trackingId}/close`);
    expect(closeRes.statusCode).toBe(200);
    const closed = closeRes.json<Load>();
    expect(closed).toMatchObject({ status: "closed", outcome: "completed", closedBy: "shipper" });
    expect(closed.coveragePercent).toEqual(expect.any(Number));
    expect(closed.live).toBeNull();
    expect((await detail(shipper.token, trackingId)).json<Load>().live).toBeNull();
    expect(
      (await listLoads(shipper.token)).find((load) => load.id === trackingId)?.live,
    ).toBeNull();
    expectApiError(await view(shipper.token, trackingId), 404, "not_found");
  });
});
