import { randomUUID } from "node:crypto";
import {
  CREDIT_ENTRIES_LIMIT,
  type Load,
  RULES,
  type ShipperCredits,
  shipperCreditsSchema,
} from "@rastreio/shared";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createUserWithSession,
  expectApiError,
  inject,
  insertLoad,
} from "../test/auth-fixtures.js";
import { insertCreditEntry } from "../test/load-fixtures.js";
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

const getCredits = (token: string) => call(token, "GET", "/credits");

/** A closed cancelled load of the shipper with its credit entry, aged `minutesAgo` back. */
async function giveCancelledCredit(shipperId: string, minutesAgo = 0): Promise<string> {
  const loadId = await insertLoad(testApp.db, { shipperId, status: "closed" });
  await insertCreditEntry(testApp.db, {
    shipperId,
    loadId,
    kind: "cancelled",
    amountCents: RULES.LOAD_PRICE_CENTS,
    createdAt: sql`now() - ${minutesAgo} * interval '1 minute'`,
  });
  return loadId;
}

describe("GET /credits (AC-04.14)", () => {
  it("AC-04.14 lists the shipper's own credit entries newest first, with the load of each", async () => {
    const shipper = await newUser("shipper");
    const cancelledLoadId = await giveCancelledCredit(shipper.user.id, 180);

    const createRes = await call(shipper.token, "POST", "/loads", {
      requestId: randomUUID(),
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
      name: "NF 4821",
      expectedPixTotalCents: 0,
    });
    expect(createRes.statusCode).toBe(201);
    const namedLoad = createRes.json<Load>();
    expect(namedLoad).toMatchObject({ name: "NF 4821", status: "paid" });

    const newerCancelledId = await giveCancelledCredit(shipper.user.id, 60);

    const res = await getCredits(shipper.token);
    expect(res.statusCode).toBe(200);
    const body = res.json<ShipperCredits>();
    expect(shipperCreditsSchema.safeParse(body).success).toBe(true);
    expect(body.balanceCents).toBe(RULES.LOAD_PRICE_CENTS);
    expect(body.entries.map((entry) => entry.kind)).toEqual([
      "applied_to_load",
      "cancelled",
      "cancelled",
    ]);
    expect(body.entries[0]).toMatchObject({
      kind: "applied_to_load",
      amountCents: -RULES.LOAD_PRICE_CENTS,
      load: {
        id: namedLoad.id,
        name: "NF 4821",
        pickupAddress: "Rua A, 1",
        dropoffAddress: "Rua B, 2",
      },
    });
    expect(body.entries[1]).toMatchObject({
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
      load: {
        id: newerCancelledId,
        name: null,
        pickupAddress: "Rua A, 1",
        dropoffAddress: "Rua B, 2",
      },
    });
    expect(body.entries[2]).toMatchObject({
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
      load: {
        id: cancelledLoadId,
        name: null,
        pickupAddress: "Rua A, 1",
        dropoffAddress: "Rua B, 2",
      },
    });
    const times = body.entries.map((entry) => Date.parse(entry.createdAt));
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i - 1]).toBeGreaterThan(times[i] ?? 0);
    }

    const other = await newUser("shipper");
    const otherRes = await getCredits(other.token);
    expect(otherRes.statusCode).toBe(200);
    expect(otherRes.json<ShipperCredits>()).toEqual({ balanceCents: 0, entries: [] });
  });

  it("AC-04.14 caps the entries at CREDIT_ENTRIES_LIMIT and keeps the whole balance", async () => {
    const shipper = await newUser("shipper");
    const total = CREDIT_ENTRIES_LIMIT + 5;
    const loadIds: string[] = [];
    for (let i = 0; i < total; i += 1) {
      loadIds.push(await giveCancelledCredit(shipper.user.id, i));
    }

    const res = await getCredits(shipper.token);
    expect(res.statusCode).toBe(200);
    const body = res.json<ShipperCredits>();
    expect(shipperCreditsSchema.safeParse(body).success).toBe(true);
    expect(body.balanceCents).toBe(total * RULES.LOAD_PRICE_CENTS);
    expect(body.entries).toHaveLength(CREDIT_ENTRIES_LIMIT);
    expect(body.entries.map((entry) => entry.load?.id)).toEqual(
      loadIds.slice(0, CREDIT_ENTRIES_LIMIT),
    );
    const times = body.entries.map((entry) => Date.parse(entry.createdAt));
    for (let i = 1; i < times.length; i += 1) {
      expect(times[i - 1]).toBeGreaterThan(times[i] ?? 0);
    }
  });

  it("AC-04.14 returns a zero balance and no entries for an account without credit", async () => {
    const shipper = await newUser("shipper");
    const res = await getCredits(shipper.token);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ balanceCents: 0, entries: [] });
  });

  it("AC-04.14 answers a driver like GET /loads and requires a session", async () => {
    const driver = await newUser("driver");
    const creditsRes = await getCredits(driver.token);
    const loadsRes = await call(driver.token, "GET", "/loads");
    expect(creditsRes.statusCode).toBe(loadsRes.statusCode);
    expectApiError(creditsRes, 403, "forbidden");

    const anonymous = await inject(testApp.app, { method: "GET", url: "/credits" });
    expectApiError(anonymous, 401, "unauthorized");
  });
});
