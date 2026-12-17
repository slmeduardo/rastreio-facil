import { randomUUID } from "node:crypto";
import { type Load, type LoadQuote, RULES } from "@rastreio/shared";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loads, pixCharges, shipperCreditEntries } from "../db/schema.js";
import { findCreditBalanceMismatches } from "../payments/credit-reconciliation.js";
import { dueChargesQuery, PixChargesService } from "../payments/pix-charges.service.js";
import { pixTxid } from "../payments/pix-txid.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";
import { createUserWithSession, expectApiError, insertLoad } from "../test/auth-fixtures.js";
import { insertCreditEntry, insertPixCharge } from "../test/load-fixtures.js";
import { createTestApp, getFakePixProvider, type TestApp } from "../test/test-app.js";
import { LoadPaymentsService } from "./load-payments.service.js";
import { markLoadPaid } from "./load-state.js";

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

const newShipper = () => createUserWithSession(testApp.app, { role: "shipper" });

function get(token: string, url: string) {
  return testApp.app.inject({ url, headers: { authorization: `Bearer ${token}` } });
}

function body(expectedPixTotalCents: number, requestId: string = randomUUID()) {
  return {
    requestId,
    pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
    dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
    expectedPixTotalCents,
  };
}

function post(token: string, payload: ReturnType<typeof body>) {
  return testApp.app.inject({
    method: "POST",
    url: "/loads",
    headers: { authorization: `Bearer ${token}` },
    payload,
  });
}

async function pixTotal(token: string): Promise<number> {
  return (await get(token, "/loads/quote")).json<LoadQuote>().pixTotalCents;
}

async function create(token: string): Promise<Load> {
  const res = await post(token, body(await pixTotal(token)));
  expect(res.statusCode).toBe(201);
  return res.json<Load>();
}

/** Credit comes from a cancelled load, as the database requires. */
async function giveCredit(shipperId: string): Promise<void> {
  const loadId = await insertLoad(testApp.db, { shipperId, status: "closed" });
  await insertCreditEntry(testApp.db, {
    shipperId,
    loadId,
    kind: "cancelled",
    amountCents: RULES.LOAD_PRICE_CENTS,
  });
}

const balance = (shipperId: string) =>
  testApp.app.get(ShipperCreditService).balance(testApp.db, shipperId);

async function entriesOf(loadId: string) {
  const rows = await testApp.db
    .select({ kind: shipperCreditEntries.kind, amount: shipperCreditEntries.amountCents })
    .from(shipperCreditEntries)
    .where(eq(shipperCreditEntries.loadId, loadId))
    .orderBy(asc(shipperCreditEntries.createdAt));
  return rows.map((row) => [row.kind, row.amount]);
}

const chargesOf = (loadId: string) =>
  testApp.db.select().from(pixCharges).where(eq(pixCharges.loadId, loadId));

const loadsOf = (shipperId: string) =>
  testApp.db.select().from(loads).where(eq(loads.shipperId, shipperId));

/** An awaiting load that used 500 of credit, its charge past deadline and grace. */
async function dueLoadWithCredit(shipperId: string): Promise<string> {
  await giveCredit(shipperId);
  return testApp.db.transaction(async (tx) => {
    const [load] = await tx
      .insert(loads)
      .values({
        shipperId,
        createRequestId: randomUUID(),
        priceCents: RULES.LOAD_PRICE_CENTS,
        creditAppliedCents: 500,
        driverRewardCents: RULES.DRIVER_REWARD_CENTS,
        platformShareCents: RULES.PLATFORM_SHARE_CENTS,
        pickupAddress: "Rua A, 1",
        pickupLat: 0,
        pickupLng: 0,
        dropoffAddress: "Rua B, 2",
        dropoffLat: 0,
        dropoffLng: 0,
      })
      .returning({ id: loads.id });
    if (!load) throw new Error("insert returned no row");
    await testApp.app
      .get(ShipperCreditService)
      .applyToLoad(tx, { id: load.id, shipperId, creditAppliedCents: 500 });
    await insertPixCharge(tx, load.id, {
      baseCents: RULES.LOAD_PRICE_CENTS - 500,
      totalCents: RULES.LOAD_PRICE_CENTS - 500,
      createdAt: sql`now() - interval '1 hour'`,
      expiresAt: sql`now() - interval '10 minutes'`,
    });
    return load.id;
  });
}

describe("POST /loads", () => {
  it("issues the Pix once per requestId", async () => {
    const { token, user } = await newShipper();
    const payload = body(await pixTotal(token));

    const first = await post(token, payload);
    expect(first.statusCode).toBe(201);
    expect(first.headers["cache-control"]).toBe("no-store");
    const load = first.json<Load>();
    expect(load).toMatchObject({ status: "awaiting_payment", pix: { status: "pending" } });
    expect(load.pix?.totalCents).toBe(payload.expectedPixTotalCents);

    const again = await post(token, payload);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(load);
    expect(await loadsOf(user.id)).toHaveLength(1);
    expect(await chargesOf(load.id)).toHaveLength(1);
  });

  it("pays with credit alone, with no charge, and does not debit twice", async () => {
    const { token, user } = await newShipper();
    await giveCredit(user.id);
    const payload = body(0);

    const load = (await post(token, payload)).json<Load>();
    expect((await post(token, payload)).statusCode).toBe(200);

    expect(load).toMatchObject({ status: "paid", pix: null });
    expect(await chargesOf(load.id)).toEqual([]);
    expect(await entriesOf(load.id)).toEqual([["applied_to_load", -RULES.LOAD_PRICE_CENTS]]);
    expect(await balance(user.id)).toBe(0);
  });

  it("refuses a total the shipper did not see, writing nothing", async () => {
    const { token, user } = await newShipper();
    const res = await post(token, body((await pixTotal(token)) - 1));
    expectApiError(res, 409, "quote_changed");
    expect(await loadsOf(user.id)).toEqual([]);
  });

  it("caps the loads awaiting payment", async () => {
    const { token } = await newShipper();
    for (let i = 0; i < 3; i += 1) await create(token);
    const res = await post(token, body(await pixTotal(token)));
    expectApiError(res, 409, "too_many_pending_loads");
  });

  it("undoes the load when the provider is down, and hides it", async () => {
    const { token, user } = await newShipper();
    const payload = body(await pixTotal(token));
    getFakePixProvider(testApp.app).failNextCreate("unavailable");

    expectApiError(await post(token, payload), 503, "pix_unavailable");
    expectApiError(await post(token, payload), 503, "pix_unavailable");

    const [row] = await loadsOf(user.id);
    expect(row?.status).toBe("payment_expired");
    expect((await chargesOf(row?.id ?? ""))[0]?.status).toBe("failed");
    expect((await get(token, "/loads")).json()).toEqual({ loads: [] });
    expectApiError(await get(token, `/loads/${row?.id}`), 404, "not_found");
  });

  it("resumes a charge left in `creating` by the same requestId", async () => {
    const { token } = await newShipper();
    const payload = body(await pixTotal(token));
    const load = (await post(token, payload)).json<Load>();
    // As if the process had died before the second transaction.
    const [charge] = await chargesOf(load.id);
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(pixCharges)
        .set({ status: "creating", providerChargeId: null, copyPasteCode: null })
        .where(eq(pixCharges.id, charge?.id ?? ""));
    });

    const again = await post(token, payload);
    expect(again.statusCode).toBe(200);
    expect(again.json<Load>().pix).toMatchObject({
      status: "pending",
      copyPasteCode: load.pix?.copyPasteCode,
    });
    expect(getFakePixProvider(testApp.app).chargeFor(pixTxid(charge?.id ?? ""))).toBeDefined();
  });
});

describe("ownership and roles", () => {
  it("shows a load only to its shipper", async () => {
    const owner = await newShipper();
    const other = await newShipper();
    const load = await create(owner.token);

    expect((await get(owner.token, `/loads/${load.id}`)).json()).toEqual(load);
    expectApiError(await get(other.token, `/loads/${load.id}`), 404, "not_found");
    expectApiError(await get(owner.token, "/loads/not-a-uuid"), 404, "not_found");
    expect((await get(other.token, "/loads")).json()).toEqual({ loads: [] });
  });

  it("refuses a driver", async () => {
    const { token } = await createUserWithSession(testApp.app, { role: "driver" });
    for (const url of ["/loads/quote", "/loads", `/loads/${randomUUID()}`]) {
      expectApiError(await get(token, url), 403, "forbidden");
    }
    expectApiError(await post(token, body(0)), 403, "forbidden");
  });
});

describe("Pix expiry", () => {
  it("ends a due charge once, even with two sweeps, and gives the credit back", async () => {
    const { user } = await newShipper();
    const loadId = await dueLoadWithCredit(user.id);
    const before = await balance(user.id);
    const payments = testApp.app.get(LoadPaymentsService);

    await Promise.all([payments.expireUnpaid(), payments.expireUnpaid()]);

    expect((await chargesOf(loadId))[0]?.status).toBe("expired");
    const [load] = await testApp.db.select().from(loads).where(eq(loads.id, loadId));
    expect(load?.status).toBe("payment_expired");
    expect(await entriesOf(loadId)).toEqual([
      ["applied_to_load", -500],
      ["released_from_load", 500],
    ]);
    expect(await balance(user.id)).toBe(before + 500);
  });

  it("leaves a charge inside the grace period", async () => {
    const { token } = await newShipper();
    const load = await create(token);
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(pixCharges)
        .set({
          createdAt: sql`now() - interval '1 hour'`,
          expiresAt: sql`now() - interval '1 minute'`,
        })
        .where(eq(pixCharges.loadId, load.id));
    });
    await testApp.app.get(LoadPaymentsService).expireUnpaid();
    expect((await chargesOf(load.id))[0]?.status).toBe("pending");
  });

  it("uses the partial index with a generic plan", async () => {
    const query = dueChargesQuery(testApp.db, 100).toSQL();
    const plan = await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local plan_cache_mode = force_generic_plan`);
      await tx.execute(sql`set local enable_seqscan = off`);
      await tx.execute(sql.raw(`prepare due_charges as ${query.sql}`));
      const rows = await tx.execute(sql.raw("explain execute due_charges(5, 100)"));
      await tx.execute(sql`deallocate due_charges`);
      return JSON.stringify(rows);
    });
    expect(plan).toContain("pix_charges_open_expires_idx");
  });
});

describe("charge transitions", () => {
  it("only fails a `creating` charge and only confirms a `pending` one", async () => {
    const { token } = await newShipper();
    const charges = testApp.app.get(PixChargesService);
    const load = await create(token);
    const [pending] = await chargesOf(load.id);
    const id = pending?.id ?? "";

    expect(await charges.fail(testApp.db, id)).toBe(false);
    await testApp.db.transaction(async (tx) => {
      expect(await charges.confirm(tx, id)).toBe(true);
      await markLoadPaid(tx, load.id);
    });
    expect(await charges.confirm(testApp.db, id)).toBe(false);

    // A `creating` charge cannot be paid.
    const other = await insertLoad(testApp.db, {
      shipperId: (await newShipper()).user.id,
      status: "awaiting_payment",
    });
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(pixCharges)
        .set({ status: "creating", providerChargeId: null, copyPasteCode: null })
        .where(eq(pixCharges.loadId, other));
    });
    expect(await charges.confirm(testApp.db, (await chargesOf(other))[0]?.id ?? "")).toBe(false);
  });

  it("refuses paid → payment_expired in the database", async () => {
    const { user } = await newShipper();
    const loadId = await insertLoad(testApp.db, { shipperId: user.id, status: "paid" });
    await expect(
      testApp.db
        .update(loads)
        .set({ status: "payment_expired", paidAt: null })
        .where(eq(loads.id, loadId)),
    ).rejects.toMatchObject({
      cause: { constraint_name: "loads_expiry_requires_unpaid" },
    });
  });
});
