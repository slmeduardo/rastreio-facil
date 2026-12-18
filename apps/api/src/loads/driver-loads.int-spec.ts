import { randomUUID } from "node:crypto";
import {
  CODE_ALPHABET,
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverActiveLoad,
  type Load,
  RULES,
} from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadCodes, pixChargeReversals, pixCharges, shipperCreditEntries } from "../db/schema.js";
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
const cancel = (token: string, id: string) => call(token, "POST", `/loads/${id}/cancel`);
const activeOf = async (token: string) =>
  (await call(token, "GET", "/driver/load")).json<DriverActiveLoad>().load;
const balance = (shipperId: string) =>
  testApp.app.get(ShipperCreditService).balance(testApp.db, shipperId);

/** A load paid in full with credit, by the real route, so the code is issued as in production. */
async function paidLoad() {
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
    pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
    dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
    expectedPixTotalCents: 0,
  });
  expect(res.statusCode).toBe(201);
  const load = res.json<Load>();
  const code = load.code ?? "";
  return { shipper, load, code };
}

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
