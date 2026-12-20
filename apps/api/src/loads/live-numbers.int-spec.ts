import {
  CURRENT_TRACKING_CONSENT_VERSION,
  distanceMeters,
  type Load,
  type LoadList,
  type LoadTracking,
  type Position,
  RULES,
} from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loads, trackingPoints } from "../db/schema.js";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { coveragePercent } from "./coverage.js";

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
  for (let index = 0; index < points.length; index += 1000) {
    await testApp.db
      .insert(trackingPoints)
      .values(
        points
          .slice(index, index + 1000)
          .map((point) => ({ loadId, recordedAt: point.at, lat: point.lat, lng: point.lng })),
      );
  }
}

const expectedKm = (position: Position) => Math.round(distanceMeters(position, DROPOFF) / 100) / 10;

/** A tracking load whose tracking started at `startedAt` (test database only). */
async function trackingLoadStartedAt(startedAt: Date) {
  const { shipper, driver, id } = await trackingLoad();
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.update(loads).set({ trackingStartedAt: startedAt }).where(eq(loads.id, id));
  });
  return { shipper, driver, id };
}

/** Deterministic PRNG (mulberry32) so the random cases are reproducible. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick(next: () => number, options: readonly number[]): number {
  const index = Math.min(options.length - 1, Math.floor(next() * options.length));
  return options[index] ?? 0;
}

describe("live coverage with every point (AC-24.1)", () => {
  it("AC-24.1 a long tracking with more than 5000 points and no gap has 100% coverage", async () => {
    const now = Date.now();
    const startedAt = new Date(now - 60 * MIN);
    const { shipper, id } = await trackingLoadStartedAt(startedAt);
    const points: TestPoint[] = [
      { at: new Date(now - 59 * MIN), lat: -23.5, lng: -46.6 },
      { at: new Date(now - 35 * MIN), lat: -23.6, lng: -46.7 },
    ];
    const denseStart = now - 10 * MIN;
    for (let index = 0; index < 5_100; index += 1) {
      points.push({
        at: new Date(denseStart + index * 100),
        lat: -23.6 - index * 0.000001,
        lng: -46.7,
      });
    }
    await addPoints(id, points);

    const tracking = (await view(shipper.token, id)).json<LoadTracking>();
    expect(tracking.coveragePercent).toBe(100);
    expect((await detail(shipper.token, id)).json<Load>().live?.coveragePercent).toBe(100);
    expect(
      (await listLoads(shipper.token)).find((load) => load.id === id)?.live?.coveragePercent,
    ).toBe(100);
  });

  it("AC-24.1 a perfect load viewed after the deadline stays 100%", async () => {
    const now = Date.now();
    const startedAt = new Date(now - (RULES.TRACKING_MAX_HOURS + 2) * 60 * MIN);
    const deadline = startedAt.getTime() + RULES.TRACKING_MAX_HOURS * 60 * MIN;
    const { shipper, id } = await trackingLoadStartedAt(startedAt);
    const points: TestPoint[] = [];
    for (let at = startedAt.getTime(); at <= deadline - MIN; at += 20 * MIN) {
      const step = (at - startedAt.getTime()) / (20 * MIN);
      points.push({ at: new Date(at), lat: -23.5 - step * 0.01, lng: -46.6 });
    }
    await addPoints(id, points);

    const tracking = (await view(shipper.token, id)).json<LoadTracking>();
    expect(tracking.coveragePercent).toBe(100);
    expect((await detail(shipper.token, id)).json<Load>().live?.coveragePercent).toBe(100);
    expect(
      (await listLoads(shipper.token)).find((load) => load.id === id)?.live?.coveragePercent,
    ).toBe(100);
  });

  it("AC-24.1 matches coveragePercent on seeded random point sets with stops and moving gaps", async () => {
    const baseNow = Date.now();
    const next = seededRandom(0x24a1);
    for (let trial = 0; trial < 8; trial += 1) {
      const firstGap = pick(next, [2, 10, 35, 50]);
      const thenGaps = [1, 5, 20, 35, 50, 80];
      const count = 5 + Math.floor(next() * 5);
      let minute = firstGap;
      let lat = -23.5 + next() * 0.1;
      let lng = -46.6 + next() * 0.1;
      const offsets: { minute: number; lat: number; lng: number }[] = [{ minute, lat, lng }];
      for (let index = 1; index < count; index += 1) {
        minute += pick(next, thenGaps);
        if (next() < 0.4) {
          // A stop: under 300 m from the previous point.
          lat += (next() - 0.5) * 0.002;
          lng += (next() - 0.5) * 0.002;
        } else {
          // Moving: more than 1 km from the previous point.
          lat += (next() < 0.5 ? -1 : 1) * (0.01 + next() * 0.05);
          lng += (next() - 0.5) * 0.1;
        }
        offsets.push({ minute, lat, lng });
      }
      const finalGap = pick(next, [1, 5, 20, 40]);
      const duration = (minute + finalGap) * MIN;
      const startedAt = new Date(baseNow - duration);
      const { shipper, id } = await trackingLoadStartedAt(startedAt);
      const points: TestPoint[] = offsets.map((offset) => ({
        at: new Date(startedAt.getTime() + offset.minute * MIN),
        lat: offset.lat,
        lng: offset.lng,
      }));
      await addPoints(id, points);

      const tracking = (await view(shipper.token, id)).json<LoadTracking>();
      const expected = coveragePercent({
        startedAt: startedAt.getTime(),
        endedAt: Date.now(),
        points: points.map((point) => ({ at: point.at.getTime(), lat: point.lat, lng: point.lng })),
        endPosition: null,
      });
      expect(tracking.coveragePercent).toBe(expected);
      expect((await detail(shipper.token, id)).json<Load>().live?.coveragePercent).toBe(expected);
    }
  });
});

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
