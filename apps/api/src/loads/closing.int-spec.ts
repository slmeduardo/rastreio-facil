import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverActiveLoad,
  type Load,
  RECEIPT_MAX_BYTES,
} from "@rastreio/shared";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliveryReceipts, loads, shipperCreditEntries } from "../db/schema.js";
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
const row = async (id: string) =>
  (await testApp.db.select().from(loads).where(eq(loads.id, id)))[0];
const receipts = (id: string) =>
  testApp.db.select().from(deliveryReceipts).where(eq(deliveryReceipts.loadId, id));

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

    // Under 10 minutes of tracking: the driver is not penalized.
    expect(res.json<Load>().outcome).toBe("completed");
    expect(await row(id)).toMatchObject({ closedBy: "shipper", coveragePercent: 100 });
    // A photo arriving later returns the result and stores nothing.
    expect((await deliver(driver.token, id)).statusCode).toBe(200);
    expect(await receipts(id)).toHaveLength(0);

    const paid = await insertLoad(testApp.db, { shipperId: other.user.id, status: "paid" });
    expectApiError(await close(other.token, paid), 409, "load_not_closable");
  });

  it("gives one outcome when the photo and the confirmation arrive together", async () => {
    const { shipper, driver, id } = await trackedLoad();

    const answers = await Promise.all([deliver(driver.token, id), close(shipper.token, id)]);

    expect(answers.map((res) => res.statusCode)).toEqual([200, 200]);
    const closed = await row(id);
    expect(closed?.outcome).toBe("completed");
    expect(await receipts(id)).toHaveLength(closed?.closedBy === "receipt" ? 1 : 0);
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
