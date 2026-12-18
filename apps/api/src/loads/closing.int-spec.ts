import { randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  CODE_ALPHABET,
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverActiveLoad,
  type Load,
  RECEIPT_MAX_BYTES,
  RULES,
} from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deliveryReceipts,
  driverWalletEntries,
  loadCodes,
  loads,
  shipperCreditEntries,
} from "../db/schema.js";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { LoadClosingService } from "./load-closing.service.js";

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

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
/** At the dropoff of `insertLoad`. */
const receipt = (extra: object = {}) => ({
  takenAt: new Date().toISOString(),
  lat: -22.9,
  lng: -43.2,
  photoBase64: JPEG,
  ...extra,
});
const deliver = (token: string, id: string, body: object = receipt()) =>
  call(token, "POST", `/driver/loads/${id}/receipt`, body);
const close = (token: string, id: string) => call(token, "POST", `/loads/${id}/close`);
const interrupt = (token: string, id: string) =>
  call(token, "POST", `/driver/loads/${id}/interrupt`);
const row = async (id: string) =>
  (await testApp.db.select().from(loads).where(eq(loads.id, id)))[0];
const rewards = (id: string) =>
  testApp.db.select().from(driverWalletEntries).where(eq(driverWalletEntries.loadId, id));
const credits = (id: string) =>
  testApp.db.select().from(shipperCreditEntries).where(eq(shipperCreditEntries.loadId, id));
const receipts = (id: string) =>
  testApp.db.select().from(deliveryReceipts).where(eq(deliveryReceipts.loadId, id));

const randomCode = () =>
  Array.from({ length: RULES.CODE_LENGTH }, () =>
    CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length)),
  ).join("");

/** A paid load with an active code, ready to be linked via `POST /driver/load`. */
async function linkableLoad() {
  const shipper = await newUser("shipper");
  const id = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
  const code = randomCode();
  await testApp.db.insert(loadCodes).values({
    loadId: id,
    code,
    expiresAt: sql`now() + interval '1 day'`,
  });
  return { shipper, id, code };
}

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

describe("closing a load (rules 6.4, 7 and 8)", () => {
  it("shows the receipt only to the shipper of the closed load", async () => {
    const { shipper, driver, id } = await trackedLoad();
    const read = (token: string) => call(token, "GET", `/loads/${id}/receipt`);

    expectApiError(await read(shipper.token), 404, "not_found");
    expect((await deliver(driver.token, id)).statusCode).toBe(200);
    expectApiError(await read((await newUser("shipper")).token), 404, "not_found");
    expectApiError(await read(driver.token), 403, "forbidden");

    const answer = await read(shipper.token);
    expect(answer.statusCode).toBe(200);
    expect(answer.headers["cache-control"]).toBe("no-store");
    expect(answer.json()).toMatchObject({ photoBase64: JPEG });
    const load = (await call(shipper.token, "GET", `/loads/${id}`)).json<Load>();
    expect(load.receiptTakenAt).toBe(answer.json().takenAt);
  });

  it("accepts the receipt only from the linked driver, near the destination, as a small JPEG", async () => {
    const { shipper, driver, id } = await trackedLoad();
    const other = await newUser("driver");

    expectApiError(await deliver(other.token, id), 404, "not_found");
    expectApiError(await deliver(shipper.token, id), 403, "forbidden");
    const far = await deliver(driver.token, id, receipt({ lat: -22.87 }));
    expectApiError(far, 409, "receipt_too_far");
    expect(far.body).not.toContain("-22.87");
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
    expectApiError(
      await deliver(driver.token, id, receipt({ photoBase64: png })),
      400,
      "invalid_receipt",
    );
    const big = Buffer.alloc(RECEIPT_MAX_BYTES + 1, 0xff).toString("base64");
    expectApiError(
      await deliver(driver.token, id, receipt({ photoBase64: big })),
      400,
      "invalid_receipt",
    );
    const early = receipt({ takenAt: new Date(Date.now() - 3_600_000).toISOString() });
    expectApiError(await deliver(driver.token, id, early), 400, "invalid_receipt");
    expect(await receipts(id)).toHaveLength(0);
    expect((await row(id))?.status).toBe("tracking");
  });

  it("closes once at the photo time, stores the photo privately and pays only the driver", async () => {
    const { shipper, driver, id } = await trackedLoad();
    const body = receipt();

    const res = await deliver(driver.token, id, body);

    expect(res.statusCode).toBe(200);
    expect(res.json<DriverActiveLoad>().lastResult).toMatchObject({
      outcome: "completed",
      rewardCents: 700,
    });
    const closed = await row(id);
    expect(closed).toMatchObject({ closedBy: "receipt", coveragePercent: 100 });
    // The shipper sees the coverage of the closed load, informative only (spec 04, ADR 0050).
    const seen = (await call(shipper.token, "GET", `/loads/${id}`)).json<Load>();
    expect(seen.coveragePercent).toBe(100);
    expect(closed?.closedAt?.getTime()).toBeLessThanOrEqual(Date.parse(body.takenAt));
    const [stored] = await receipts(id);
    const directory = process.env.RECEIPT_STORAGE_DIR ?? "";
    expect(existsSync(join(directory, stored?.storageKey ?? "missing"))).toBe(true);

    expect((await deliver(driver.token, id)).statusCode).toBe(200);
    expect((await close(shipper.token, id)).statusCode).toBe(200);
    expect(await receipts(id)).toHaveLength(1);
    expect(await row(id)).toEqual(closed);
    expectApiError(
      await call(shipper.token, "POST", `/loads/${id}/cancel`),
      409,
      "load_not_cancellable",
    );

    // The database itself: no second outcome, no credit for the shipper, no rewriting.
    await expect(
      testApp.db.update(loads).set({ outcome: "low_coverage" }).where(eq(loads.id, id)),
    ).rejects.toBeDefined();
    await expect(
      testApp.db.update(loads).set({ closedBy: "shipper" }).where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_closing_immutable" } });
    await expect(
      testApp.db.insert(shipperCreditEntries).values({
        shipperId: shipper.user.id,
        loadId: id,
        kind: "cancelled",
        amountCents: 1500,
      }),
    ).rejects.toMatchObject({
      cause: { constraint_name: "shipper_credit_entries_matches_load" },
    });
    await expect(
      testApp.db.update(deliveryReceipts).set({ lat: 0 }).where(eq(deliveryReceipts.loadId, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "delivery_receipts_immutable" } });
  });

  it("lets only the owning shipper close, and only during tracking", async () => {
    const { shipper, driver, id } = await trackedLoad();
    const other = await newUser("shipper");
    expectApiError(await close(other.token, id), 404, "not_found");
    expectApiError(await close(driver.token, id), 403, "forbidden");

    const res = await close(shipper.token, id);

    // The load ends now, but nothing is judged before the phone syncs.
    expect(res.json<Load>()).toMatchObject({ status: "tracking", outcome: null });
    expect(res.json<Load>().shipperClosedAt).toBeDefined();
    expectApiError(await call(shipper.token, "GET", `/loads/${id}/tracking`), 404, "not_found");
    // A photo taken after the close only confirms the sync and is not stored.
    const later = receipt({ takenAt: new Date(Date.now() + 1000).toISOString() });
    expect((await deliver(driver.token, id, later)).statusCode).toBe(200);
    expect(await receipts(id)).toHaveLength(0);
    // Under 10 minutes of tracking: the driver is not penalized.
    expect(await row(id)).toMatchObject({
      status: "closed",
      outcome: "completed",
      closedBy: "shipper",
      coveragePercent: 100,
    });

    const paid = await insertLoad(testApp.db, { shipperId: other.user.id, status: "paid" });
    expectApiError(await close(other.token, paid), 409, "load_not_closable");
  });

  it("gives one outcome when the photo and the confirmation arrive together", async () => {
    const { shipper, driver, id } = await trackedLoad();

    const answers = await Promise.all([deliver(driver.token, id), close(shipper.token, id)]);

    expect(answers.map((res) => res.statusCode)).toEqual([200, 200]);
    const closed = await row(id);
    // Whichever came first, the receipt (which follows the points) ends in at most one outcome.
    if (closed?.status === "closed") {
      expect(closed.outcome).toBe("completed");
      expect(await receipts(id)).toHaveLength(closed.closedBy === "receipt" ? 1 : 0);
    } else {
      expect(closed?.shipperClosedAt).not.toBeNull();
    }
  });

  it("judges a shipper's close once, after the sync, discarding later points", async () => {
    const { shipper, driver, id } = await trackedLoad();
    expectApiError(
      await call(driver.token, "POST", `/driver/loads/${id}/sync-complete`),
      409,
      "load_not_closable",
    );
    await close(shipper.token, id);
    const at = (await row(id))?.shipperClosedAt;
    const point = (ms: number) => ({
      recordedAt: new Date((at?.getTime() ?? 0) + ms).toISOString(),
      lat: -22.9,
      lng: -43.2,
    });

    const sent = await call(driver.token, "POST", `/driver/loads/${id}/points`, {
      points: [point(-1), point(1000)],
    });
    expect(sent.json()).toEqual({ accepted: 1, ignored: 1, shipperClosedAt: at?.toISOString() });

    // Pending: no reward, and the driver stays busy.
    expect(await rewards(id)).toHaveLength(0);
    const current = await call(driver.token, "GET", "/driver/load");
    expect(current.json<DriverActiveLoad>().load?.shipperClosedAt).toBe(at?.toISOString());
    // The database itself refuses to judge it before the sync or the deadline.
    await expect(
      testApp.db
        .update(loads)
        .set({
          status: "closed",
          outcome: "completed",
          closedBy: "shipper",
          coveragePercent: 100,
          closedAt: at,
        })
        .where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_decision_after_sync" } });
    await testApp.app.get(LoadClosingService).decideOverdue();
    expect((await row(id))?.status).toBe("tracking");
    await expect(
      testApp.db
        .update(loads)
        .set({ shipperClosedAt: new Date(0) })
        .where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_pending_close" } });

    const confirm = () => call(driver.token, "POST", `/driver/loads/${id}/sync-complete`);
    const answers = await Promise.all([confirm(), confirm()]);
    expect(answers.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(await row(id)).toMatchObject({ outcome: "completed", closedAt: at });
    expect(await rewards(id)).toHaveLength(1);
  });

  it("judges with what there is once the sync deadline passes", async () => {
    const { shipper, id } = await trackedLoad();
    await close(shipper.token, id);
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(loads)
        .set({
          trackingStartedAt: sql`now() - interval '100 hours'`,
          shipperClosedAt: sql`date_trunc('milliseconds', now() - interval '97 hours')`,
        })
        .where(eq(loads.id, id));
    });

    await testApp.app.get(LoadClosingService).decideOverdue();

    // Three hours without a point: only the first 30 minutes are covered.
    expect(await row(id)).toMatchObject({
      outcome: "low_coverage",
      coveragePercent: 16,
      pointsSyncedAt: null,
    });
  });

  it("refuses in the database a close from tracking without its evidence", async () => {
    const { id } = await trackedLoad();
    const set = (values: Partial<typeof loads.$inferInsert>) =>
      testApp.db
        .update(loads)
        .set({ status: "closed", closedAt: new Date(), ...values })
        .where(eq(loads.id, id));
    const rejectedBy = (name: string) => ({ cause: { constraint_name: name } });

    await expect(set({ outcome: "completed" })).rejects.toMatchObject(
      rejectedBy("loads_closing_evidence"),
    );
    await expect(
      set({ outcome: "completed", closedBy: "receipt", coveragePercent: 100 }),
    ).rejects.toMatchObject(rejectedBy("loads_closing_evidence"));
    await expect(
      set({ outcome: "completed", closedBy: "shipper", coveragePercent: 69 }),
    ).rejects.toMatchObject(rejectedBy("loads_coverage_matches_outcome"));
  });
});

describe("interrupting a trip (AC-05.7)", () => {
  async function expectSingleOutcome(id: string) {
    const closed = await row(id);
    expect(closed?.status).toBe("closed");
    expect(["completed", "unproven_delivery"]).toContain(closed?.outcome);
    const rewardRows = await rewards(id);
    expect(rewardRows.length).toBeLessThanOrEqual(1);
    if (closed?.outcome === "completed") {
      expect(closed.interruptedAt).toBeNull();
      expect(rewardRows).toHaveLength(1);
    } else {
      expect(closed?.interruptedAt).not.toBeNull();
      expect(rewardRows).toHaveLength(0);
    }
  }

  it("AC-05.7 ends a tracked load at once as unproven, keeps the price and frees the driver", async () => {
    const { driver, id } = await trackedLoad();

    const res = await interrupt(driver.token, id);

    expect(res.statusCode).toBe(200);
    const body = res.json<DriverActiveLoad>();
    const closed = await row(id);
    expect(closed).toMatchObject({
      status: "closed",
      outcome: "unproven_delivery",
      closedBy: null,
      shipperClosedAt: null,
    });
    expect(closed?.interruptedAt).not.toBeNull();
    expect(closed?.interruptedAt).toEqual(closed?.closedAt);
    expect(body.load).toBeNull();
    expect(body.lastResult).toEqual({
      loadId: id,
      outcome: "interrupted",
      endedAt: closed?.closedAt?.toISOString(),
      rewardCents: 0,
      dropoffAddress: "Rua B, 2",
    });
    // The platform keeps the R$ 15: no credit back to the shipper and no reward to the driver.
    expect(await rewards(id)).toHaveLength(0);
    expect(await credits(id)).toHaveLength(0);
    expect(closed?.priceCents).toBe(RULES.LOAD_PRICE_CENTS);

    const next = await linkableLoad();
    const linked = await call(driver.token, "POST", "/driver/load", { code: next.code });

    expect(linked.statusCode).toBe(200);
    expect(linked.json<DriverActiveLoad>().load?.id).toBe(next.id);
  });

  it("AC-05.7 repeating the interrupt answers the same and changes nothing", async () => {
    const { driver, id } = await trackedLoad();
    const first = await interrupt(driver.token, id);
    expect(first.statusCode).toBe(200);
    const before = await row(id);

    const again = await interrupt(driver.token, id);

    expect(again.statusCode).toBe(200);
    expect(again.json<DriverActiveLoad>()).toEqual(first.json<DriverActiveLoad>());
    expect(await row(id)).toEqual(before);
    expect(await rewards(id)).toHaveLength(0);
    expect(await credits(id)).toHaveLength(0);
  });

  it("AC-05.7 refuses to interrupt a linked load that has not started tracking", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const id = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "linked",
    });

    expectApiError(await interrupt(driver.token, id), 409, "not_tracking");

    expect(await row(id)).toMatchObject({
      status: "linked",
      outcome: null,
      interruptedAt: null,
    });
  });

  it("AC-05.7 refuses to interrupt a load the shipper already closed", async () => {
    const { shipper, driver, id } = await trackedLoad();
    expect((await close(shipper.token, id)).statusCode).toBe(200);

    expectApiError(await interrupt(driver.token, id), 409, "not_tracking");

    const current = await row(id);
    expect(current).toMatchObject({
      status: "tracking",
      outcome: null,
      interruptedAt: null,
    });
    expect(current?.shipperClosedAt).not.toBeNull();
  });

  it("AC-05.7 answers not_found for a load of another driver", async () => {
    const { id } = await trackedLoad();
    const other = await newUser("driver");

    expectApiError(await interrupt(other.token, id), 404, "not_found");

    expect(await row(id)).toMatchObject({
      status: "tracking",
      outcome: null,
      interruptedAt: null,
    });
  });

  it("AC-05.7 leaves one outcome when the interrupt races the receipt", async () => {
    const { driver, id } = await trackedLoad();

    await Promise.all([interrupt(driver.token, id), deliver(driver.token, id)]);

    await expectSingleOutcome(id);
  });

  it("AC-05.7 leaves one outcome when the interrupt races the shipper's close and sync", async () => {
    const { shipper, driver, id } = await trackedLoad();
    const sync = () => call(driver.token, "POST", `/driver/loads/${id}/sync-complete`);

    await Promise.all([
      interrupt(driver.token, id),
      (async () => {
        await close(shipper.token, id);
        await sync();
      })(),
    ]);

    await expectSingleOutcome(id);
  });
});
