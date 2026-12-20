import { randomInt, randomUUID } from "node:crypto";
import {
  CODE_ALPHABET,
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverActiveLoad,
  type DriverLoadPreview,
  distanceMeters,
  type Load,
  RULES,
} from "@rastreio/shared";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  loadCodes,
  loads,
  pixChargeReversals,
  pixCharges,
  shipperCreditEntries,
} from "../db/schema.js";
import { findCreditBalanceMismatches } from "../payments/credit-reconciliation.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";
import {
  createUserWithSession,
  expectApiError,
  FIXTURE_PASSWORD,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { insertCreditEntry } from "../test/load-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { DriverSwapService } from "./driver-swap.service.js";
import { LoadClosingService } from "./load-closing.service.js";
import { LoadPaymentsService } from "./load-payments.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  try {
    expect(await findCreditBalanceMismatches(testApp.db)).toEqual([]);
  } finally {
    await testApp.app.close();
  }
});

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

function call(token: string, method: "GET" | "POST", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const link = (token: string, code: string) => call(token, "POST", "/driver/load", { code });
const preview = (token: string, code: string) =>
  call(token, "POST", "/driver/load/preview", { code });
const cancel = (token: string, id: string) => call(token, "POST", `/loads/${id}/cancel`);
const releaseDriver = (token: string, id: string) =>
  call(token, "POST", `/loads/${id}/release-driver`);
const driverLoad = async (token: string) =>
  (await call(token, "GET", "/driver/load")).json<DriverActiveLoad>();
const activeOf = async (token: string) => (await driverLoad(token)).load;
const loadRow = async (id: string) =>
  (await testApp.db.select().from(loads).where(eq(loads.id, id)))[0];
const balance = (shipperId: string) =>
  testApp.app.get(ShipperCreditService).balance(testApp.db, shipperId);

const randomCode = () =>
  Array.from({ length: RULES.CODE_LENGTH }, () =>
    CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length)),
  ).join("");

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
const receipt = (extra: object = {}) => ({
  takenAt: new Date().toISOString(),
  lat: -22.9,
  lng: -43.2,
  photoBase64: JPEG,
  ...extra,
});
const deliver = (token: string, id: string, body: object = receipt()) =>
  call(token, "POST", `/driver/loads/${id}/receipt`, body);
const closeLoad = (token: string, id: string) => call(token, "POST", `/loads/${id}/close`);
const interrupt = (token: string, id: string) =>
  call(token, "POST", `/driver/loads/${id}/interrupt`);

/** A tracked load of a new shipper and driver, started by the real route. */
async function trackedLoad() {
  const shipper = await newUser("shipper");
  const driver = await newUser("driver");
  const id = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver.user.id,
    status: "linked",
  });
  const started = await call(driver.token, "POST", `/driver/loads/${id}/tracking`, {
    consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
  });
  expect(started.statusCode).toBe(200);
  return { shipper, driver, id };
}

/** A load paid in full with credit, by the real route, so the code is issued as in production. */
async function paidLoad(name?: string) {
  const shipper = await newUser("shipper");
  const old = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "closed" });
  await insertCreditEntry(testApp.db, {
    shipperId: shipper.user.id,
    loadId: old,
    kind: "cancelled",
    amountCents: RULES.LOAD_PRICE_CENTS,
  });
  const res = await call(shipper.token, "POST", "/loads", {
    requestId: randomUUID(),
    ...(name !== undefined && { name }),
    pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
    dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
    expectedPixTotalCents: 0,
  });
  expect(res.statusCode).toBe(201);
  const load = res.json<Load>();
  const code = load.code ?? "";
  return { shipper, load, code };
}

/** A paid Pix load with an active code and a recorded reversal (returned Pix). */
async function returnedPaidLoad() {
  const shipper = await newUser("shipper");
  const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
  const code = randomCode();
  await testApp.db.insert(loadCodes).values({
    loadId,
    code,
    expiresAt: sql`now() + interval '1 day'`,
  });
  const [charge] = await testApp.db
    .select({ id: pixCharges.id })
    .from(pixCharges)
    .where(eq(pixCharges.loadId, loadId));
  await testApp.db.insert(pixChargeReversals).values({
    chargeId: charge?.id ?? "",
    endToEndId: randomUUID().replaceAll("-", ""),
    amountCents: RULES.LOAD_PRICE_CENTS,
    reason: "med",
    origin: "webhook",
  });
  return { shipper, loadId, code };
}

const codeStatusesOf = async (loadId: string) =>
  (
    await testApp.db
      .select({ status: loadCodes.status })
      .from(loadCodes)
      .where(eq(loadCodes.loadId, loadId))
  ).map((row) => row.status);

describe("linking by code (rules 5.2 and 5.3)", () => {
  it("shows the code to its shipper and the load to the driver who pasted it, only", async () => {
    const { shipper, load, code } = await paidLoad();
    expect(code).toMatch(new RegExp(`^[${CODE_ALPHABET}]{${RULES.CODE_LENGTH}}$`));
    const driver = await newUser("driver");

    const res = await link(driver.token, code.toLowerCase());

    expect(res.statusCode).toBe(200);
    expect(res.json<DriverActiveLoad>().load).toEqual({
      id: load.id,
      status: "linked",
      name: null,
      pickup: load.pickup,
      dropoff: load.dropoff,
      rewardCents: RULES.DRIVER_REWARD_CENTS,
      addressChanges: [],
      trackingEndsAt: null,
    });
    // Sent again after a lost answer.
    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect(await activeOf((await newUser("driver")).token)).toBeNull();
    const seen = (await call(shipper.token, "GET", `/loads/${load.id}`)).json<Load>();
    expect(seen).toMatchObject({ status: "linked", code: null });
    const other = await newUser("shipper");
    expectApiError(await cancel(other.token, load.id), 404, "not_found");
    expectApiError(await call(other.token, "GET", "/driver/load"), 403, "forbidden");
  });

  it("gives a code to only one of two drivers at once", async () => {
    const { code } = await paidLoad();
    const drivers = [await newUser("driver"), await newUser("driver")];

    const results = await Promise.all(drivers.map((driver) => link(driver.token, code)));

    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 404]);
    const active = await Promise.all(drivers.map((driver) => activeOf(driver.token)));
    expect(active.filter((load) => load !== null)).toHaveLength(1);
  });

  it("keeps one active load per driver, also with two codes at once", async () => {
    const [first, second] = [await paidLoad(), await paidLoad()];
    const driver = await newUser("driver");

    const results = await Promise.all([
      link(driver.token, first.code),
      link(driver.token, second.code),
    ]);

    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 409]);
  });

  it("blocks the account for a while after too many wrong codes", async () => {
    const { code } = await paidLoad();
    const driver = await newUser("driver");
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expectApiError(await link(driver.token, "2".repeat(12)), 404, "invalid_code");
    }

    expectApiError(await link(driver.token, code), 429, "too_many_attempts");
    expect(await activeOf(driver.token)).toBeNull();
  });
});

describe("previewing a load (AC-05.2)", () => {
  it("AC-05.2 shows the load without linking it or spending the swap", async () => {
    const { shipper, load, code } = await paidLoad();
    const first = await newUser("driver");
    const second = await newUser("driver");

    const res = await preview(first.token, code.toLowerCase());

    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json<DriverLoadPreview>()).toEqual({
      pickup: load.pickup,
      dropoff: load.dropoff,
      distanceMeters: Math.round(distanceMeters(load.pickup, load.dropoff)),
      rewardCents: RULES.DRIVER_REWARD_CENTS,
      name: null,
    });
    expect(await activeOf(first.token)).toBeNull();
    expect(await loadRow(load.id)).toMatchObject({
      status: "paid",
      driverId: null,
      driverSwaps: 0,
    });
    expect((await call(shipper.token, "GET", `/loads/${load.id}`)).json<Load>()).toMatchObject({
      status: "paid",
      code,
    });

    const linked = await link(second.token, code);

    expect(linked.statusCode).toBe(200);
    expect(linked.json<DriverActiveLoad>().load?.id).toBe(load.id);
    expect(await loadRow(load.id)).toMatchObject({
      status: "linked",
      driverId: second.user.id,
      driverSwaps: 0,
    });
  });

  it("AC-05.2 refuses a wrong, used, revoked, expired or unpaid code with invalid_code", async () => {
    const driver = await newUser("driver");

    expectApiError(await preview(driver.token, "2".repeat(RULES.CODE_LENGTH)), 404, "invalid_code");

    const used = await paidLoad();
    const usedDriver = await newUser("driver");
    expect((await link(usedDriver.token, used.code)).statusCode).toBe(200);
    expectApiError(await preview(driver.token, used.code), 404, "invalid_code");

    const revoked = await paidLoad();
    const revokedDriver = await newUser("driver");
    expect((await link(revokedDriver.token, revoked.code)).statusCode).toBe(200);
    expect((await releaseDriver(revoked.shipper.token, revoked.load.id)).statusCode).toBe(200);
    expectApiError(await preview(driver.token, revoked.code), 404, "invalid_code");

    const expired = await paidLoad();
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(loadCodes)
        .set({ expiresAt: sql`now() - interval '1 minute'` })
        .where(eq(loadCodes.loadId, expired.load.id));
    });
    expectApiError(await preview(driver.token, expired.code), 404, "invalid_code");

    const unpaidShipper = await newUser("shipper");
    const unpaidId = await insertLoad(testApp.db, {
      shipperId: unpaidShipper.user.id,
      status: "awaiting_payment",
    });
    const unpaidCode = randomCode();
    await testApp.db.insert(loadCodes).values({
      loadId: unpaidId,
      code: unpaidCode,
      expiresAt: sql`now() + interval '1 day'`,
    });
    expectApiError(await preview(driver.token, unpaidCode), 404, "invalid_code");
    expect(await activeOf(driver.token)).toBeNull();
  });

  it("AC-05.2 counts wrong previews toward the link attempt limit", async () => {
    const { code } = await paidLoad();
    const driver = await newUser("driver");

    for (let attempt = 0; attempt < 10; attempt += 1) {
      expectApiError(
        await preview(driver.token, "2".repeat(RULES.CODE_LENGTH)),
        404,
        "invalid_code",
      );
    }

    expectApiError(await preview(driver.token, code), 429, "too_many_attempts");
    expectApiError(await link(driver.token, code), 429, "too_many_attempts");
    expect(await activeOf(driver.token)).toBeNull();
  });

  it("AC-05.2 refuses a preview while the driver already has an active load", async () => {
    const active = await paidLoad();
    const other = await paidLoad();
    const driver = await newUser("driver");
    const second = await newUser("driver");
    expect((await link(driver.token, active.code)).statusCode).toBe(200);

    expectApiError(await preview(driver.token, other.code), 409, "driver_has_active_load");

    expect(await loadRow(other.load.id)).toMatchObject({
      status: "paid",
      driverId: null,
      driverSwaps: 0,
    });
    expect((await link(second.token, other.code)).statusCode).toBe(200);
  });

  it("shows the load name in the preview (AC-20.5)", async () => {
    const { code } = await paidLoad("NF 4821");
    const driver = await newUser("driver");

    const res = await preview(driver.token, code);

    expect(res.statusCode).toBe(200);
    expect(res.json<DriverLoadPreview>().name).toBe("NF 4821");
  });
});

describe("returned Pix before linking", () => {
  it("refuses preview and link with invalid_code and revokes the active code (AC-20.3)", async () => {
    const forPreview = await returnedPaidLoad();
    const previewDriver = await newUser("driver");

    expectApiError(await preview(previewDriver.token, forPreview.code), 404, "invalid_code");
    expect(await loadRow(forPreview.loadId)).toMatchObject({ status: "paid", driverId: null });
    expect(await codeStatusesOf(forPreview.loadId)).toEqual(["revoked"]);
    expect(await activeOf(previewDriver.token)).toBeNull();

    const forLink = await returnedPaidLoad();
    const linkDriver = await newUser("driver");

    expectApiError(await link(linkDriver.token, forLink.code), 404, "invalid_code");
    expect(await loadRow(forLink.loadId)).toMatchObject({ status: "paid", driverId: null });
    expect(await codeStatusesOf(forLink.loadId)).toEqual(["revoked"]);
    expect(await activeOf(linkDriver.token)).toBeNull();
  });
});

describe("last result (AC-05.9)", () => {
  const holdsRewardForAWeek = (lastResult: DriverActiveLoad["lastResult"]) => {
    const availableAt = lastResult?.availableAt;
    expect(availableAt).toBeDefined();
    expect(lastResult?.endedAt).toBeDefined();
    const heldFor = Date.parse(availableAt ?? "") - Date.parse(lastResult?.endedAt ?? "");
    const week = RULES.REWARD_HOLD_HOURS * 3_600_000;
    expect(heldFor).toBeGreaterThanOrEqual(week - 60_000);
    expect(heldFor).toBeLessThanOrEqual(week + 60_000);
  };

  it("AC-05.9 reports a load completed by receipt with endedAt, availableAt and closedBy", async () => {
    const { driver, id } = await trackedLoad();
    const body = receipt();
    expect((await deliver(driver.token, id, body)).statusCode).toBe(200);

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toMatchObject({
      loadId: id,
      outcome: "completed",
      closedBy: "receipt",
      rewardCents: RULES.DRIVER_REWARD_CENTS,
      dropoffAddress: "Rua B, 2",
    });
    // The API takes the photo time, held to its own clock: a few ms may differ.
    const drift = Date.parse(answer.lastResult?.endedAt ?? "") - Date.parse(body.takenAt);
    expect(Math.abs(drift)).toBeLessThan(1_000);
    holdsRewardForAWeek(answer.lastResult);
  });

  it("AC-05.9 reports a load completed by the shipper with closedBy shipper", async () => {
    const { shipper, driver, id } = await trackedLoad();
    expect((await closeLoad(shipper.token, id)).statusCode).toBe(200);
    const closed = await loadRow(id);
    expect(closed).toMatchObject({ status: "closed", outcome: "completed", closedBy: "shipper" });

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toMatchObject({
      loadId: id,
      outcome: "completed",
      endedAt: closed?.closedAt?.toISOString(),
      closedBy: "shipper",
      rewardCents: RULES.DRIVER_REWARD_CENTS,
      dropoffAddress: "Rua B, 2",
    });
    holdsRewardForAWeek(answer.lastResult);
  });

  it("AC-05.9 reports an unproven delivery with its end time and no reward", async () => {
    const { driver, id } = await trackedLoad();
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(loads)
        .set({ trackingStartedAt: sql`now() - interval '193 hours'` })
        .where(eq(loads.id, id));
    });
    await testApp.app.get(LoadClosingService).closeUnproven();
    const closed = await loadRow(id);
    expect(closed).toMatchObject({ status: "closed", outcome: "unproven_delivery" });

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toEqual({
      loadId: id,
      outcome: "unproven_delivery",
      endedAt: closed?.closedAt?.toISOString(),
      rewardCents: 0,
      dropoffAddress: "Rua B, 2",
    });
  });

  it("AC-05.9 reports a legacy low coverage load with its end time and no reward", async () => {
    const { shipper, driver, id } = await trackedLoad();
    expect((await closeLoad(shipper.token, id)).statusCode).toBe(200);
    // Only loads closed before part 14 have `low_coverage`: bypass the guards to write one.
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(loads).set({ outcome: "low_coverage" }).where(eq(loads.id, id));
    });
    const closed = await loadRow(id);
    expect(closed).toMatchObject({ status: "closed", outcome: "low_coverage" });

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toEqual({
      loadId: id,
      outcome: "low_coverage",
      endedAt: closed?.closedAt?.toISOString(),
      rewardCents: 0,
      dropoffAddress: "Rua B, 2",
    });
  });

  it("AC-05.9 reports an interrupted trip with its end time and no reward", async () => {
    const { driver, id } = await trackedLoad();
    expect((await interrupt(driver.token, id)).statusCode).toBe(200);
    const closed = await loadRow(id);

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toEqual({
      loadId: id,
      outcome: "interrupted",
      endedAt: closed?.closedAt?.toISOString(),
      rewardCents: 0,
      dropoffAddress: "Rua B, 2",
    });
  });

  it("AC-05.9 reports a driver released by the shipper with its end time and no reward", async () => {
    const { shipper, load, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect((await releaseDriver(shipper.token, load.id)).statusCode).toBe(200);
    const [revoked] = await testApp.db
      .select()
      .from(loadCodes)
      .where(and(eq(loadCodes.loadId, load.id), eq(loadCodes.code, code)));

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toEqual({
      loadId: load.id,
      outcome: "released",
      endedAt: revoked?.revokedAt?.toISOString(),
      rewardCents: 0,
      dropoffAddress: load.dropoff.address,
    });
  });

  it("AC-05.9 reports a driver released by the linked deadline as released", async () => {
    const { load, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update load_codes set used_at = now() - interval '8 days' where load_id = ${load.id}`,
      );
    });
    await testApp.app.get(DriverSwapService).releaseIdle();
    const [revoked] = await testApp.db
      .select()
      .from(loadCodes)
      .where(and(eq(loadCodes.loadId, load.id), eq(loadCodes.code, code)));

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toEqual({
      loadId: load.id,
      outcome: "released",
      endedAt: revoked?.revokedAt?.toISOString(),
      rewardCents: 0,
      dropoffAddress: load.dropoff.address,
    });
  });

  it("AC-05.9 reports a load cancelled by the shipper while linked", async () => {
    const { shipper, load, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect((await cancel(shipper.token, load.id)).statusCode).toBe(200);
    const closed = await loadRow(load.id);

    const answer = await driverLoad(driver.token);

    expect(answer.load).toBeNull();
    expect(answer.lastResult).toEqual({
      loadId: load.id,
      outcome: "cancelled",
      endedAt: closed?.closedAt?.toISOString(),
      rewardCents: 0,
      dropoffAddress: load.dropoff.address,
    });
  });

  it("AC-05.9 gives no last result for a load the driver withdrew from", async () => {
    const { load, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);

    const withdrawn = await call(driver.token, "POST", `/driver/loads/${load.id}/withdraw`);

    expect(withdrawn.statusCode).toBe(200);
    expect(withdrawn.json<DriverActiveLoad>()).toEqual({ load: null });
    expect(await driverLoad(driver.token)).toEqual({ load: null });
  });

  it("AC-05.9 reports the newest event, even after an older completed load", async () => {
    const older = await trackedLoad();
    expect((await deliver(older.driver.token, older.id)).statusCode).toBe(200);
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(loads)
        .set({ closedAt: sql`now() - interval '2 hours'` })
        .where(eq(loads.id, older.id));
    });

    const cancelled = await paidLoad();
    expect((await link(older.driver.token, cancelled.code)).statusCode).toBe(200);
    expect((await cancel(cancelled.shipper.token, cancelled.load.id)).statusCode).toBe(200);
    expect((await driverLoad(older.driver.token)).lastResult).toMatchObject({
      loadId: cancelled.load.id,
      outcome: "cancelled",
      rewardCents: 0,
    });
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(loads)
        .set({ closedAt: sql`now() - interval '30 minutes'` })
        .where(eq(loads.id, cancelled.load.id));
    });

    const released = await paidLoad();
    expect((await link(older.driver.token, released.code)).statusCode).toBe(200);
    expect((await releaseDriver(released.shipper.token, released.load.id)).statusCode).toBe(200);
    expect((await driverLoad(older.driver.token)).lastResult).toMatchObject({
      loadId: released.load.id,
      outcome: "released",
      rewardCents: 0,
    });
  });
});

describe("cancelling (rules 5.5 and 4.3)", () => {
  it("gives the price back once, frees the driver and kills the code", async () => {
    const { shipper, load, code } = await paidLoad();
    const driver = await newUser("driver");
    await link(driver.token, code);
    expect(await balance(shipper.user.id)).toBe(0);

    const results = await Promise.all([
      cancel(shipper.token, load.id),
      cancel(shipper.token, load.id),
    ]);

    expect(results.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(results[0]?.json<Load>()).toMatchObject({ status: "closed", outcome: "cancelled" });
    expect(await balance(shipper.user.id)).toBe(RULES.LOAD_PRICE_CENTS);
    expect(await activeOf(driver.token)).toBeNull();
    expectApiError(await link((await newUser("driver")).token, code), 404, "invalid_code");
  });

  it("never leaves a cancelled load linkable when racing a driver", async () => {
    const { shipper, load, code } = await paidLoad();
    const driver = await newUser("driver");

    const [cancelled, linked] = await Promise.all([
      cancel(shipper.token, load.id),
      link(driver.token, code),
    ]);

    expect(cancelled.statusCode).toBe(200);
    expect([200, 404]).toContain(linked.statusCode);
    expect(await activeOf(driver.token)).toBeNull();
    expect(await balance(shipper.user.id)).toBe(RULES.LOAD_PRICE_CENTS);
  });

  it("refuses an unpaid or tracked load, and a returned Pix gives no credit", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const shipperId = shipper.user.id;
    const unpaid = await insertLoad(testApp.db, { shipperId, status: "awaiting_payment" });
    const tracked = await insertLoad(testApp.db, {
      shipperId,
      driverId: driver.user.id,
      status: "tracking",
    });
    const returned = await insertLoad(testApp.db, { shipperId, status: "paid" });
    const [charge] = await testApp.db
      .select({ id: pixCharges.id })
      .from(pixCharges)
      .where(eq(pixCharges.loadId, returned));
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: charge?.id ?? "",
      endToEndId: randomUUID().replaceAll("-", ""),
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "med",
      origin: "support",
    });

    for (const id of [unpaid, tracked, returned]) {
      expectApiError(await cancel(shipper.token, id), 409, "load_not_cancellable");
    }
    expect(await balance(shipperId)).toBe(0);
  });
});

describe("deleting an account with credit (rule 3)", () => {
  it("requires the acknowledgement and records the loss", async () => {
    const { shipper, load } = await paidLoad();
    await cancel(shipper.token, load.id);
    const remove = (extra: object) =>
      call(shipper.token, "POST", "/auth/account/delete", {
        password: FIXTURE_PASSWORD,
        ...extra,
      });

    const refused = await remove({});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toEqual({
      code: "balance_not_acknowledged",
      balanceCents: RULES.LOAD_PRICE_CENTS,
    });
    expect((await remove({ acknowledgeBalanceLoss: true })).statusCode).toBe(204);

    expect(await balance(shipper.user.id)).toBe(0);
    const entries = await testApp.db
      .select({ kind: shipperCreditEntries.kind, amount: shipperCreditEntries.amountCents })
      .from(shipperCreditEntries)
      .where(eq(shipperCreditEntries.shipperId, shipper.user.id));
    expect(entries).toContainEqual({
      kind: "account_deleted_forfeit",
      amount: -RULES.LOAD_PRICE_CENTS,
    });
  });
});

describe("driver swap (rule 5.6)", () => {
  const release = (token: string, id: string) => call(token, "POST", `/loads/${id}/release-driver`);
  const withdraw = (token: string, id: string) =>
    call(token, "POST", `/driver/loads/${id}/withdraw`);
  const read = async (token: string, id: string) =>
    (await call(token, "GET", `/loads/${id}`)).json<Load>();
  const run = () => testApp.app.get(LoadPaymentsService).expireUnusedCodes();

  it("swaps once with a new code, then leaves the load codeless until it expires", async () => {
    const { shipper, load, code } = await paidLoad();
    const id = load.id;
    const first = await newUser("driver");
    const second = await newUser("driver");
    expect((await link(first.token, code)).statusCode).toBe(200);
    expectApiError(await release((await newUser("shipper")).token, id), 404, "not_found");
    expectApiError(await withdraw(second.token, id), 404, "not_found");

    expect((await release(shipper.token, id)).statusCode).toBe(200);
    expect((await release(shipper.token, id)).statusCode).toBe(200);
    const swapped = await read(shipper.token, id);
    expect(swapped).toMatchObject({ status: "paid" });
    expect(swapped.code).not.toBe(code);
    expect(await activeOf(first.token)).toBeNull();
    expectApiError(await link(first.token, code), 404, "invalid_code");

    expect((await link(second.token, swapped.code ?? "")).statusCode).toBe(200);
    expect((await read(shipper.token, id)).canReleaseDriver).toBeUndefined();
    expectApiError(await release(shipper.token, id), 409, "swap_not_allowed");
    expect((await withdraw(second.token, id)).statusCode).toBe(200);
    expect(await read(shipper.token, id)).toMatchObject({ status: "paid", code: null });

    await run();
    expect(await read(shipper.token, id)).toMatchObject({ status: "paid" });
    await testApp.db
      .update(loadCodes)
      .set({ expiresAt: sql`now() - interval '1 minute'` })
      .where(eq(loadCodes.loadId, id));
    await run();
    expect(await read(shipper.token, id)).toMatchObject({ outcome: "code_expired" });
    expect(await balance(shipper.user.id)).toBe(RULES.LOAD_PRICE_CENTS);
  });

  it("releases a driver who never started tracking, and refuses once tracked", async () => {
    const { shipper, load, code } = await paidLoad();
    const id = load.id;
    const driver = await newUser("driver");
    await link(driver.token, code);
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update load_codes set used_at = now() - interval '8 days' where load_id = ${id}`,
      );
    });
    await testApp.app.get(DriverSwapService).releaseIdle();
    expect(await activeOf(driver.token)).toBeNull();
    const swapped = await read(shipper.token, id);

    await link(driver.token, swapped.code ?? "");
    await call(driver.token, "POST", `/driver/loads/${id}/tracking`, {
      consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
    });
    expectApiError(await withdraw(driver.token, id), 409, "swap_not_allowed");
    expectApiError(await release(shipper.token, id), 409, "swap_not_allowed");
  });
});
