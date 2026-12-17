import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  deliveryReceipts,
  loadCodes,
  loads,
  pixChargeReversals,
  pixCharges,
  pixPayments,
  routeSummaries,
  shipperCreditBalances,
  shipperCreditEntries,
  trackingPoints,
} from "../db/schema.js";
import { FinancialRetentionService } from "../payments/financial-retention.service.js";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { LoadClosingService } from "./load-closing.service.js";
import { LoadPaymentsService } from "./load-payments.service.js";
import { RouteSummaryService } from "./route-summary.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });
const row = async (id: string) =>
  (await testApp.db.select().from(loads).where(eq(loads.id, id)))[0];
const credit = (loadId: string) =>
  testApp.db.select().from(shipperCreditEntries).where(eq(shipperCreditEntries.loadId, loadId));
const points = (loadId: string) =>
  testApp.db.select().from(trackingPoints).where(eq(trackingPoints.loadId, loadId));

/** Test database only: writes past dates that the guards would never let happen so fast. */
async function backdate(loadId: string, values: Record<string, unknown>) {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx.update(loads).set(values).where(eq(loads.id, loadId));
  });
}

async function load(status: "paid" | "tracking" | "closed") {
  const shipper = await newUser("shipper");
  const driver = status === "paid" ? undefined : await newUser("driver");
  const id = await insertLoad(testApp.db, {
    shipperId: shipper.user.id,
    driverId: driver?.user.id,
    status,
  });
  return { shipperId: shipper.user.id, id, shipper, driver };
}

describe("routines (rules 5.2, 6.3, 6.4 and 8)", () => {
  it("expires an unused code once, giving the credit once, even run twice at the same time", async () => {
    const due = await load("paid");
    const fresh = await load("paid");
    const code = (loadId: string, expiresAt: ReturnType<typeof sql>) =>
      testApp.db.insert(loadCodes).values({
        loadId,
        code: randomUUID()
          .replace(/[^2-9a-f]/g, "")
          .padEnd(12, "2")
          .slice(0, 12)
          .toUpperCase(),
        expiresAt,
      });
    await code(due.id, sql`now() - interval '1 second'`);
    await code(fresh.id, sql`now() + interval '1 day'`);
    const service = testApp.app.get(LoadPaymentsService);

    await Promise.all([service.expireUnusedCodes(), service.expireUnusedCodes()]);

    expect(await row(due.id)).toMatchObject({ status: "closed", outcome: "code_expired" });
    expect(await credit(due.id)).toMatchObject([{ kind: "code_expired", amountCents: 1500 }]);
    expect((await row(fresh.id))?.status).toBe("paid");
    expect(await credit(fresh.id)).toHaveLength(0);
  });

  it("closes as unproven only after the sync window and never over the shipper's pending close", async () => {
    const [due, pending, recent] = [
      await load("tracking"),
      await load("tracking"),
      await load("tracking"),
    ];
    const longAgo = sql`now() - interval '193 hours'`;
    await backdate(due.id, { trackingStartedAt: longAgo });
    await backdate(pending.id, { trackingStartedAt: longAgo, shipperClosedAt: sql`now()` });
    await backdate(recent.id, { trackingStartedAt: sql`now() - interval '191 hours'` });
    await testApp.db.insert(trackingPoints).values([
      { loadId: due.id, recordedAt: new Date(Date.now() - 100 * 3_600_000), lat: 1, lng: 1 },
      { loadId: due.id, recordedAt: new Date(), lat: 1, lng: 1 },
    ]);

    await testApp.app.get(LoadClosingService).closeUnproven();

    const closed = await row(due.id);
    expect(closed).toMatchObject({ outcome: "unproven_delivery", closedBy: null });
    expect(await credit(due.id)).toHaveLength(0);
    // Only what was recorded after the end of the load is gone.
    expect(await points(due.id)).toHaveLength(1);
    expect(await row(pending.id)).toMatchObject({ status: "tracking", outcome: null });
    expect((await row(recent.id))?.status).toBe("tracking");
  });

  it("lets a photo taken within 96 h and uploaded later win, and nothing taken after", async () => {
    const { id, shipper, driver } = await load("tracking");
    const startedAt = Date.now() - 100 * 3_600_000;
    await backdate(id, { trackingStartedAt: new Date(startedAt) });
    // Parked at the destination since the start.
    await testApp.db.insert(trackingPoints).values({
      loadId: id,
      recordedAt: new Date(startedAt + 60_000),
      lat: -22.9,
      lng: -43.2,
    });
    const post = (token: string, url: string, payload?: object) =>
      inject(testApp.app, {
        method: "POST",
        url,
        headers: { authorization: `Bearer ${token}` },
        payload,
      });
    const deliver = (hours: number) =>
      post(driver?.token ?? "", `/driver/loads/${id}/receipt`, {
        takenAt: new Date(startedAt + hours * 3_600_000).toISOString(),
        lat: -22.9,
        lng: -43.2,
        photoBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString("base64"),
      });

    await expect(
      testApp.db
        .update(loads)
        .set({ status: "closed", outcome: "unproven_delivery", closedAt: new Date() })
        .where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_unproven_after_window" } });
    expectApiError(await post(shipper.token, `/loads/${id}/close`), 409, "load_not_closable");
    await expect(
      testApp.db.update(loads).set({ shipperClosedAt: new Date() }).where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_close_within_limit" } });
    expectApiError(await deliver(97), 400, "invalid_receipt");
    await expect(
      testApp.db.insert(deliveryReceipts).values({
        loadId: id,
        driverId: driver?.user.id ?? "",
        takenAt: new Date(startedAt + 97 * 3_600_000),
        lat: -22.9,
        lng: -43.2,
        storageKey: `${randomUUID()}.jpg`,
        sizeBytes: 4,
      }),
    ).rejects.toMatchObject({ cause: { constraint_name: "delivery_receipts_within_limit" } });

    expect((await deliver(95)).statusCode).toBe(200);

    expect(await row(id)).toMatchObject({ outcome: "completed", closedBy: "receipt" });
  });

  it("summarizes and deletes the points only 90 days after the load ended", async () => {
    const old = await load("closed");
    const recent = await load("closed");
    await backdate(old.id, { closedAt: sql`now() - interval '91 days'` });
    await backdate(recent.id, { closedAt: sql`now() - interval '89 days'` });
    for (const { id } of [old, recent]) {
      await testApp.db.insert(trackingPoints).values(
        [0, 1, 2].map((i) => ({
          loadId: id,
          recordedAt: new Date(Date.UTC(2020, 0, 1, i)),
          lat: -23.5512 + i,
          lng: -46.6333,
        })),
      );
    }
    const service = testApp.app.get(RouteSummaryService);

    await Promise.all([service.purgeOldPoints(), service.purgeOldPoints()]);

    expect(await points(old.id)).toHaveLength(0);
    expect(await points(recent.id)).toHaveLength(3);
    const summaries = await testApp.db
      .select()
      .from(routeSummaries)
      .where(eq(routeSummaries.loadId, old.id));
    expect(summaries).toMatchObject([
      {
        pointCount: 3,
        path: [
          [-23.55, -46.63],
          [-22.55, -46.63],
          [-21.55, -46.63],
        ],
      },
    ]);
  });

  it("deletes charges and ledgers only past the retention, with the guards on", async () => {
    const years = (n: number) => sql`now() - make_interval(years => ${n})`;
    /** A cancelled load whose charge, payment and credit are `age` years old. */
    async function records(age: number, balance: "zero" | "kept") {
      const shipper = await newUser("shipper");
      const shipperId = shipper.user.id;
      const id = await insertLoad(testApp.db, { shipperId, status: "closed" });
      await testApp.db.transaction(async (tx) => {
        await tx.execute(sql`set local session_replication_role = replica`);
        await tx
          .update(pixCharges)
          .set({ createdAt: years(age + 1), expiresAt: years(age), paidAt: years(age) })
          .where(eq(pixCharges.loadId, id));
      });
      const [charge] = await testApp.db.select().from(pixCharges).where(eq(pixCharges.loadId, id));
      const chargeId = charge?.id ?? "";
      await testApp.db.insert(pixPayments).values({
        chargeId,
        endToEndId: randomUUID().replaceAll("-", ""),
        amountCents: 1500,
        disposition: "applied",
        createdAt: years(age),
      });
      await testApp.db.insert(shipperCreditEntries).values({
        shipperId,
        loadId: id,
        kind: "cancelled",
        amountCents: 1500,
        createdAt: years(age),
      });
      if (balance === "zero") {
        await testApp.db.insert(shipperCreditEntries).values({
          shipperId,
          kind: "account_deleted_forfeit",
          amountCents: -1500,
          createdAt: years(age),
        });
      }
      return { shipperId, id, chargeId };
    }
    const old = await records(6, "zero");
    const withBalance = await records(6, "kept");
    const young = await records(4, "zero");
    const reversed = await records(6, "kept");
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: reversed.chargeId,
      endToEndId: randomUUID().replaceAll("-", ""),
      amountCents: 1500,
      reason: "refund",
      origin: "support",
    });
    const service = testApp.app.get(FinancialRetentionService);

    await service.purgeCharges();
    await service.purgeCreditLedgers();

    const charges = (id: string) =>
      testApp.db.select().from(pixCharges).where(eq(pixCharges.loadId, id));
    const ledger = (shipperId: string) =>
      testApp.db
        .select()
        .from(shipperCreditEntries)
        .where(eq(shipperCreditEntries.shipperId, shipperId));
    expect(await charges(old.id)).toHaveLength(0);
    expect(await ledger(old.shipperId)).toHaveLength(0);
    expect(
      await testApp.db
        .select()
        .from(shipperCreditBalances)
        .where(eq(shipperCreditBalances.shipperId, old.shipperId)),
    ).toHaveLength(0);
    // Money still owed stays on the books.
    expect(await ledger(withBalance.shipperId)).toHaveLength(1);
    expect(await charges(young.id)).toHaveLength(1);
    expect(await ledger(young.shipperId)).toHaveLength(2);
    // A recent reversal keeps the whole charge.
    expect(await charges(reversed.id)).toHaveLength(1);
  });
});
