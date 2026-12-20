import { randomUUID } from "node:crypto";
import {
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverActiveLoad,
  type Load,
  type LoadQuote,
  RULES,
} from "@rastreio/shared";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  loadCodes,
  loads,
  pixChargeReversals,
  pixCharges,
  shipperCreditEntries,
  users,
} from "../db/schema.js";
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

function postAction(token: string, url: string, payload?: object) {
  return testApp.app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${token}` },
    payload,
  });
}

describe("AC-04.13 load name and timeline", () => {
  it("AC-04.13 keeps the optional name in the detail, list and driver load", async () => {
    const { token, user } = await newShipper();
    await giveCredit(user.id);
    const res = await postAction(token, "/loads", { ...body(0), name: "NF 4821" });
    expect(res.statusCode).toBe(201);
    const created = res.json<Load>();
    expect(created.name).toBe("NF 4821");

    expect((await get(token, `/loads/${created.id}`)).json<Load>().name).toBe("NF 4821");
    const listed = (await get(token, "/loads")).json<{ loads: Load[] }>().loads;
    expect(listed.find((load) => load.id === created.id)?.name).toBe("NF 4821");

    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    const linked = await postAction(driver.token, "/driver/load", { code: created.code ?? "" });
    expect(linked.statusCode).toBe(200);
    expect(linked.json<DriverActiveLoad>().load?.name).toBe("NF 4821");
    const active = await get(driver.token, "/driver/load");
    expect(active.statusCode).toBe(200);
    expect(active.json<DriverActiveLoad>().load?.name).toBe("NF 4821");
  });

  it("AC-04.13 stores null without a name or with only spaces", async () => {
    const withoutShipper = await newShipper();
    const withoutRes = await postAction(
      withoutShipper.token,
      "/loads",
      body(await pixTotal(withoutShipper.token)),
    );
    expect(withoutRes.statusCode).toBe(201);
    const withoutName = withoutRes.json<Load>();
    expect(withoutName.name).toBeNull();
    expect(
      (await get(withoutShipper.token, `/loads/${withoutName.id}`)).json<Load>().name,
    ).toBeNull();
    expect(
      (await get(withoutShipper.token, "/loads"))
        .json<{ loads: Load[] }>()
        .loads.find((load) => load.id === withoutName.id)?.name,
    ).toBeNull();

    const blankShipper = await newShipper();
    const blankRes = await postAction(blankShipper.token, "/loads", {
      ...body(await pixTotal(blankShipper.token)),
      name: "   ",
    });
    expect(blankRes.statusCode).toBe(201);
    const blank = blankRes.json<Load>();
    expect(blank.name).toBeNull();
    expect((await get(blankShipper.token, `/loads/${blank.id}`)).json<Load>().name).toBeNull();
  });

  it("AC-04.13 refuses a name longer than 60 characters", async () => {
    const { token } = await newShipper();
    const res = await postAction(token, "/loads", {
      ...body(await pixTotal(token)),
      name: "x".repeat(RULES.LOAD_NAME_MAX_LENGTH + 1),
    });
    expectApiError(res, 400, "invalid_body");
    expect((await get(token, "/loads")).json()).toEqual({ loads: [] });
  });

  it("AC-04.13 builds the timeline oldest first through payment, link, swap, tracking and closing", async () => {
    const { token, user } = await newShipper();
    await giveCredit(user.id);
    const createdRes = await postAction(token, "/loads", { ...body(0), name: "NF 4821" });
    expect(createdRes.statusCode).toBe(201);
    const created = createdRes.json<Load>();
    const id = created.id;
    expect(created.timeline).toEqual([
      { kind: "created", at: created.createdAt },
      { kind: "paid", at: created.paidAt },
    ]);

    const firstDriver = await createUserWithSession(testApp.app, { role: "driver" });
    const linked = await postAction(firstDriver.token, "/driver/load", {
      code: created.code ?? "",
    });
    expect(linked.statusCode).toBe(200);
    expect((await get(token, `/loads/${id}`)).json<Load>().timeline.map((e) => e.kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
    ]);

    const releasedRes = await postAction(token, `/loads/${id}/release-driver`);
    expect(releasedRes.statusCode).toBe(200);
    const released = releasedRes.json<Load>();
    expect(released.status).toBe("paid");
    expect(released.timeline.map((e) => e.kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
      "driver_released",
    ]);
    const newCodeRow = (
      await testApp.db.select().from(loadCodes).where(eq(loadCodes.loadId, id))
    ).find((row) => row.code === released.code);
    expect(newCodeRow).toBeDefined();
    expect(released.timeline.find((e) => e.kind === "driver_released")?.at).toBe(
      newCodeRow?.createdAt.toISOString(),
    );

    const secondDriver = await createUserWithSession(testApp.app, { role: "driver" });
    const relinked = await postAction(secondDriver.token, "/driver/load", {
      code: released.code ?? "",
    });
    expect(relinked.statusCode).toBe(200);
    const afterRelink = (await get(token, `/loads/${id}`)).json<Load>();
    expect(afterRelink.timeline.map((e) => e.kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
      "driver_released",
      "driver_linked",
    ]);
    const usedCodeRow = (
      await testApp.db.select().from(loadCodes).where(eq(loadCodes.loadId, id))
    ).find((row) => row.code === released.code);
    expect(usedCodeRow?.usedAt).not.toBeNull();
    expect(afterRelink.timeline.filter((e) => e.kind === "driver_linked")[1]?.at).toBe(
      usedCodeRow?.usedAt?.toISOString(),
    );

    const started = await postAction(secondDriver.token, `/driver/loads/${id}/tracking`, {
      consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
    });
    expect(started.statusCode).toBe(200);
    expect((await get(token, `/loads/${id}`)).json<Load>().timeline.map((e) => e.kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
      "driver_released",
      "driver_linked",
      "tracking_started",
    ]);

    const closedRes = await postAction(token, `/loads/${id}/close`);
    expect(closedRes.statusCode).toBe(200);
    const closed = closedRes.json<Load>();
    expect(closed).toMatchObject({ status: "closed", outcome: "completed", closedBy: "shipper" });
    expect(closed.live).toBeNull();
    expect(closed.timeline.map((e) => e.kind)).toEqual([
      "created",
      "paid",
      "driver_linked",
      "driver_released",
      "driver_linked",
      "tracking_started",
      "closed",
    ]);
    const times = closed.timeline.map((event) => Date.parse(event.at));
    expect(times).toEqual([...times].sort((a, b) => a - b));

    const listed = (await get(token, "/loads")).json<{ loads: Load[] }>().loads;
    expect(listed.find((load) => load.id === id)?.timeline.map((e) => e.kind)).toEqual(
      closed.timeline.map((e) => e.kind),
    );
  });
});

describe("AC-24.3 — prazos do rastreio na API", () => {
  it("AC-24.3 devolve trackingEndsAt e resultBy só em tracking e trackingEndsAt ao motorista", async () => {
    const shipper = await newShipper();
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    const trackingId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "tracking",
    });
    const linkedDriver = await createUserWithSession(testApp.app, { role: "driver" });
    const linkedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: linkedDriver.user.id,
      status: "linked",
    });
    const [row] = await testApp.db.select().from(loads).where(eq(loads.id, trackingId));
    const startedAt = row?.trackingStartedAt?.getTime() ?? 0;
    const tracking = (await get(shipper.token, `/loads/${trackingId}`)).json<Load>();
    expect(tracking.trackingEndsAt).toBe(
      new Date(startedAt + RULES.TRACKING_MAX_HOURS * 3_600_000).toISOString(),
    );
    expect(tracking.resultBy).toBe(
      new Date(
        startedAt + (RULES.TRACKING_MAX_HOURS + RULES.UNPROVEN_SYNC_HOURS) * 3_600_000,
      ).toISOString(),
    );
    const listed = (await get(shipper.token, "/loads")).json<{ loads: Load[] }>().loads;
    expect(listed.find((load) => load.id === trackingId)).toMatchObject({
      trackingEndsAt: tracking.trackingEndsAt,
      resultBy: tracking.resultBy,
    });

    const linked = (await get(shipper.token, `/loads/${linkedId}`)).json<Load>();
    expect(linked.trackingEndsAt).toBeUndefined();
    expect(linked.resultBy).toBeUndefined();

    const active = (await get(driver.token, "/driver/load")).json<DriverActiveLoad>();
    expect(active.load?.status).toBe("tracking");
    expect(active.load?.trackingEndsAt).toBe(tracking.trackingEndsAt);
  });
});

describe("AC-24.4 — Pix devolvido", () => {
  it("AC-24.4 marca pix.returned no detalhe e na lista quando a cobrança foi devolvida", async () => {
    const shipper = await newShipper();
    const returnedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const cleanId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const [charge] = await testApp.db
      .select({ id: pixCharges.id })
      .from(pixCharges)
      .where(eq(pixCharges.loadId, returnedId));
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: charge?.id ?? "",
      endToEndId: randomUUID().replaceAll("-", ""),
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "med",
      origin: "webhook",
    });

    const returned = (await get(shipper.token, `/loads/${returnedId}`)).json<Load>();
    expect(returned.pix?.returned).toBe(true);
    const clean = (await get(shipper.token, `/loads/${cleanId}`)).json<Load>();
    expect(clean.pix?.returned).toBe(false);
    const listed = (await get(shipper.token, "/loads")).json<{ loads: Load[] }>().loads;
    expect(listed.find((load) => load.id === returnedId)?.pix?.returned).toBe(true);
    expect(listed.find((load) => load.id === cleanId)?.pix?.returned).toBe(false);
  });

  it("AC-24.4 does not offer releasing the driver after the Pix was returned", async () => {
    const shipper = await newShipper();
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    const id = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "linked",
    });
    expect((await get(shipper.token, `/loads/${id}`)).json<Load>().canReleaseDriver).toBe(true);
    const [charge] = await testApp.db
      .select({ id: pixCharges.id })
      .from(pixCharges)
      .where(eq(pixCharges.loadId, id));
    await testApp.db.insert(pixChargeReversals).values({
      chargeId: charge?.id ?? "",
      endToEndId: randomUUID().replaceAll("-", ""),
      amountCents: RULES.LOAD_PRICE_CENTS,
      reason: "med",
      origin: "webhook",
    });

    const detail = (await get(shipper.token, `/loads/${id}`)).json<Load>();
    expect(detail.pix?.returned).toBe(true);
    expect(detail.canReleaseDriver).toBeUndefined();
    const listed = (await get(shipper.token, "/loads")).json<{ loads: Load[] }>().loads;
    expect(listed.find((load) => load.id === id)?.canReleaseDriver).toBeUndefined();
  });
});

describe("AC-24.5 — Primeiro nome do motorista", () => {
  async function namedDriver(name: string) {
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    await testApp.db.update(users).set({ name }).where(eq(users.id, driver.user.id));
    return driver;
  }

  it("AC-24.5 devolve só o primeiro nome em linked e tracking, null nos outros estados e na conta excluída", async () => {
    const shipper = await newShipper();
    const ana = await namedDriver("Ana Maria Souza");
    const bruno = await namedDriver("Bruno Costa");
    const linkedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: ana.user.id,
      status: "linked",
    });
    const trackingId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: bruno.user.id,
      status: "tracking",
    });
    const paidId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const closedDriver = await namedDriver("Carla Dias");
    const closedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: closedDriver.user.id,
      status: "closed",
    });

    const linked = (await get(shipper.token, `/loads/${linkedId}`)).json<Load>();
    expect(linked.driverFirstName).toBe("Ana");
    expect(JSON.stringify(linked)).not.toContain("Maria");
    expect(JSON.stringify(linked)).not.toContain("Souza");
    expect(JSON.stringify(linked)).not.toContain(ana.email);

    const tracking = (await get(shipper.token, `/loads/${trackingId}`)).json<Load>();
    expect(tracking.driverFirstName).toBe("Bruno");
    expect(JSON.stringify(tracking)).not.toContain("Costa");

    expect((await get(shipper.token, `/loads/${paidId}`)).json<Load>().driverFirstName).toBeNull();
    expect(
      (await get(shipper.token, `/loads/${closedId}`)).json<Load>().driverFirstName,
    ).toBeNull();

    const listed = (await get(shipper.token, "/loads")).json<{ loads: Load[] }>().loads;
    expect(listed.find((load) => load.id === linkedId)?.driverFirstName).toBe("Ana");
    expect(listed.find((load) => load.id === trackingId)?.driverFirstName).toBe("Bruno");
    expect(listed.find((load) => load.id === paidId)?.driverFirstName).toBeNull();

    await testApp.db.update(users).set({ name: null }).where(eq(users.id, ana.user.id));
    expect(
      (await get(shipper.token, `/loads/${linkedId}`)).json<Load>().driverFirstName,
    ).toBeNull();
  });
});
