import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { CURRENT_TRACKING_CONSENT_VERSION } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deliveryReceipts, loads } from "../db/schema.js";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { ReceiptRetentionService } from "./receipt-retention.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");

function call(token: string, method: "GET" | "POST", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });
const receipts = (loadId: string) =>
  testApp.db.select().from(deliveryReceipts).where(eq(deliveryReceipts.loadId, loadId));
const receiptRow = async (loadId: string) => (await receipts(loadId))[0];

function receiptFile(storageKey: string): string {
  return join(process.env.RECEIPT_STORAGE_DIR ?? "", storageKey);
}

/** A tracked load closed by its receipt, with the photo stored. */
async function deliveredLoad() {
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
  const delivered = await call(driver.token, "POST", `/driver/loads/${id}/receipt`, {
    takenAt: new Date().toISOString(),
    lat: -22.9,
    lng: -43.2,
    photoBase64: JPEG,
  });
  expect(delivered.statusCode).toBe(200);
  return { shipper, driver, id };
}

/** Test database only: writes a past date the immutable closing guard would never let happen so fast. */
async function backdateClosedAt(loadId: string) {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx
      .update(loads)
      .set({ closedAt: sql`now() - interval '91 days'` })
      .where(eq(loads.id, loadId));
  });
}

describe("receipt photo retention (rule 13)", () => {
  it("AC-10.3 deletes only the photo of a load closed more than 90 days ago and answers 410 receipt_expired", async () => {
    const old = await deliveredLoad();
    const recent = await deliveredLoad();
    await backdateClosedAt(old.id);
    const oldReceipt = await receiptRow(old.id);
    const recentReceipt = await receiptRow(recent.id);
    if (!oldReceipt || !recentReceipt) throw new Error("receipt not stored");
    expect(existsSync(receiptFile(oldReceipt.storageKey))).toBe(true);
    expect(existsSync(receiptFile(recentReceipt.storageKey))).toBe(true);
    const service = testApp.app.get(ReceiptRetentionService);

    await Promise.all([service.purgeExpiredPhotos(), service.purgeExpiredPhotos()]);

    expect(existsSync(receiptFile(oldReceipt.storageKey))).toBe(false);
    expect(existsSync(receiptFile(recentReceipt.storageKey))).toBe(true);
    const marked = await receiptRow(old.id);
    expect(marked?.photoDeletedAt).toBeInstanceOf(Date);
    expect((await receiptRow(recent.id))?.photoDeletedAt).toBeNull();
    expectApiError(
      await call(old.shipper.token, "GET", `/loads/${old.id}/receipt`),
      410,
      "receipt_expired",
    );
    const recentAnswer = await call(recent.shipper.token, "GET", `/loads/${recent.id}/receipt`);
    expect(recentAnswer.statusCode).toBe(200);
    expect(recentAnswer.json()).toMatchObject({ photoBase64: JPEG });

    // Running again is a no-op: the mark never changes and the recent photo stays.
    await service.purgeExpiredPhotos();
    expect((await receiptRow(old.id))?.photoDeletedAt).toEqual(marked?.photoDeletedAt);
    expect((await receiptRow(recent.id))?.photoDeletedAt).toBeNull();
    expect(existsSync(receiptFile(recentReceipt.storageKey))).toBe(true);
  });

  it("AC-10.3 marks a due receipt even when the photo file is already gone", async () => {
    const old = await deliveredLoad();
    await backdateClosedAt(old.id);
    const receipt = await receiptRow(old.id);
    if (!receipt) throw new Error("receipt not stored");
    rmSync(receiptFile(receipt.storageKey), { force: true });

    await testApp.app.get(ReceiptRetentionService).purgeExpiredPhotos();

    expect((await receiptRow(old.id))?.photoDeletedAt).toBeInstanceOf(Date);
    expectApiError(
      await call(old.shipper.token, "GET", `/loads/${old.id}/receipt`),
      410,
      "receipt_expired",
    );
  });

  it("AC-10.4 rejects marking photo_deleted_at before 90 days", async () => {
    const recent = await deliveredLoad();

    await expect(
      testApp.db
        .update(deliveryReceipts)
        .set({ photoDeletedAt: sql`now()` })
        .where(eq(deliveryReceipts.loadId, recent.id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "delivery_receipts_immutable" } });

    expect((await receiptRow(recent.id))?.photoDeletedAt).toBeNull();
    expect(
      (await call(recent.shipper.token, "GET", `/loads/${recent.id}/receipt`)).statusCode,
    ).toBe(200);
  });

  it("AC-10.4 allows the mark once after 90 days and rejects changing or clearing it", async () => {
    const old = await deliveredLoad();
    await backdateClosedAt(old.id);

    await testApp.db
      .update(deliveryReceipts)
      .set({ photoDeletedAt: sql`now()` })
      .where(eq(deliveryReceipts.loadId, old.id));
    const marked = await receiptRow(old.id);
    expect(marked?.photoDeletedAt).toBeInstanceOf(Date);

    await expect(
      testApp.db
        .update(deliveryReceipts)
        .set({ photoDeletedAt: sql`now() + interval '1 second'` })
        .where(eq(deliveryReceipts.loadId, old.id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "delivery_receipts_immutable" } });
    await expect(
      testApp.db
        .update(deliveryReceipts)
        .set({ photoDeletedAt: null })
        .where(eq(deliveryReceipts.loadId, old.id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "delivery_receipts_immutable" } });
    expect((await receiptRow(old.id))?.photoDeletedAt).toEqual(marked?.photoDeletedAt);
  });

  it("AC-10.4 rejects changing any other receipt column, even when setting the mark", async () => {
    const old = await deliveredLoad();
    await backdateClosedAt(old.id);

    await expect(
      testApp.db
        .update(deliveryReceipts)
        .set({ lat: 0 })
        .where(eq(deliveryReceipts.loadId, old.id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "delivery_receipts_immutable" } });
    await expect(
      testApp.db
        .update(deliveryReceipts)
        .set({ lat: 0, photoDeletedAt: sql`now()` })
        .where(eq(deliveryReceipts.loadId, old.id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "delivery_receipts_immutable" } });
    expect((await receiptRow(old.id))?.lat).toBe(-22.9);
    expect((await receiptRow(old.id))?.photoDeletedAt).toBeNull();
  });
});
