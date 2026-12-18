import { randomInt } from "node:crypto";
import {
  CODE_ALPHABET,
  CURRENT_TRACKING_CONSENT_VERSION,
  type DriverActiveLoad,
  type Load,
  type LoadPlace,
  RULES,
} from "@rastreio/shared";
import { asc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadAddressEdits, loadCodes, loads } from "../db/schema.js";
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

function call(token: string, method: "GET" | "POST" | "PATCH", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const randomCode = () =>
  Array.from({ length: RULES.CODE_LENGTH }, () =>
    CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length)),
  ).join("");

const OLD_PICKUP: LoadPlace = { address: "Rua A, 1", lat: -23.55, lng: -46.63 };
const OLD_DROPOFF: LoadPlace = { address: "Rua B, 2", lat: -22.9, lng: -43.2 };
const NEW_DROPOFF: LoadPlace = { address: "Rua C, 3", lat: -22.95, lng: -43.25 };
const NEW_PICKUP: LoadPlace = { address: "Rua D, 4", lat: -23.6, lng: -46.7 };

/** A paid load with an active code, ready to be linked or corrected. */
async function paidLoad() {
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

const link = (token: string, code: string) => call(token, "POST", "/driver/load", { code });
const release = (token: string, id: string) => call(token, "POST", `/loads/${id}/release-driver`);
const startTracking = (token: string, id: string) =>
  call(token, "POST", `/driver/loads/${id}/tracking`, {
    consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
  });
const editAddresses = (token: string, id: string, payload: object) =>
  call(token, "PATCH", `/loads/${id}/addresses`, payload);
const getLoad = async (token: string, id: string) =>
  (await call(token, "GET", `/loads/${id}`)).json<Load>();
const readDriverLoad = async (token: string) =>
  (await call(token, "GET", "/driver/load")).json<DriverActiveLoad>();
const loadRow = async (id: string) =>
  (await testApp.db.select().from(loads).where(eq(loads.id, id)))[0];
const editRows = (id: string) =>
  testApp.db
    .select()
    .from(loadAddressEdits)
    .where(eq(loadAddressEdits.loadId, id))
    .orderBy(asc(loadAddressEdits.createdAt), asc(loadAddressEdits.id));

async function linkedLoad() {
  const paid = await paidLoad();
  const driver = await newUser("driver");
  const linked = await link(driver.token, paid.code);
  expect(linked.statusCode).toBe(200);
  return { ...paid, driver };
}

async function trackedLoad() {
  const linked = await linkedLoad();
  const started = await startTracking(linked.driver.token, linked.id);
  expect(started.statusCode).toBe(200);
  return linked;
}

describe("correcting addresses (AC-06.1)", () => {
  it("AC-06.1 corrects the dropoff in paid and in linked, with history and timeline", async () => {
    for (const linked of [false, true]) {
      const base = await paidLoad();
      const driver = linked ? await newUser("driver") : null;
      if (driver) {
        expect((await link(driver.token, base.code)).statusCode).toBe(200);
      }
      const before = await getLoad(base.shipper.token, base.id);

      const res = await editAddresses(base.shipper.token, base.id, { dropoff: NEW_DROPOFF });

      expect(res.statusCode).toBe(200);
      expect(res.headers["cache-control"]).toBe("no-store");
      const updated = res.json<Load>();
      expect(updated).toMatchObject({
        id: base.id,
        status: linked ? "linked" : "paid",
        pickup: OLD_PICKUP,
        dropoff: NEW_DROPOFF,
        addressEditsLeft: 1,
        priceCents: before.priceCents,
      });
      expect(updated.code).toBe(before.code);
      const row = await loadRow(base.id);
      expect(row).toMatchObject({
        status: linked ? "linked" : "paid",
        pickupAddress: OLD_PICKUP.address,
        pickupLat: OLD_PICKUP.lat,
        pickupLng: OLD_PICKUP.lng,
        dropoffAddress: NEW_DROPOFF.address,
        dropoffLat: NEW_DROPOFF.lat,
        dropoffLng: NEW_DROPOFF.lng,
        addressEdits: 1,
      });
      if (driver) expect(row?.driverId).toBe(driver.user.id);

      const history = await editRows(base.id);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        field: "dropoff",
        fromAddress: OLD_DROPOFF.address,
        fromLat: OLD_DROPOFF.lat,
        fromLng: OLD_DROPOFF.lng,
        toAddress: NEW_DROPOFF.address,
        toLat: NEW_DROPOFF.lat,
        toLng: NEW_DROPOFF.lng,
      });
      expect(updated.timeline.filter(({ kind }) => kind === "address_edited")).toEqual([
        { kind: "address_edited", at: history[0]?.createdAt.toISOString() },
      ]);
      expect(updated.timeline.map(({ kind }) => kind)).toContain("address_edited");
    }
  });

  it("AC-06.1 changing both points counts as one correction and emits one timeline event", async () => {
    const { shipper, id } = await paidLoad();

    const res = await editAddresses(shipper.token, id, {
      pickup: NEW_PICKUP,
      dropoff: NEW_DROPOFF,
    });

    expect(res.statusCode).toBe(200);
    const updated = res.json<Load>();
    expect(updated).toMatchObject({
      pickup: NEW_PICKUP,
      dropoff: NEW_DROPOFF,
      addressEditsLeft: 1,
    });
    expect(await editRows(id)).toHaveLength(2);
    expect(updated.timeline.filter(({ kind }) => kind === "address_edited")).toHaveLength(1);
  });

  it("rejects an unchanged point or an empty body with 400 invalid_body", async () => {
    const { shipper, id } = await paidLoad();

    for (const payload of [
      {},
      { dropoff: OLD_DROPOFF },
      { pickup: OLD_PICKUP, dropoff: OLD_DROPOFF },
    ]) {
      expectApiError(await editAddresses(shipper.token, id, payload), 400, "invalid_body");
    }
    expect(await loadRow(id)).toMatchObject({
      addressEdits: 0,
      dropoffAddress: OLD_DROPOFF.address,
    });
    expect(await editRows(id)).toHaveLength(0);
  });

  it("answers not_found for another shipper and forbids a driver", async () => {
    const { id } = await paidLoad();
    const other = await newUser("shipper");
    const driver = await newUser("driver");

    expectApiError(
      await editAddresses(other.token, id, { dropoff: NEW_DROPOFF }),
      404,
      "not_found",
    );
    expectApiError(
      await editAddresses(driver.token, id, { dropoff: NEW_DROPOFF }),
      403,
      "forbidden",
    );
  });
});

describe("the correction limit (AC-06.2)", () => {
  it("AC-06.2 refuses the third correction with 409 address_edits_exhausted and changes nothing", async () => {
    const { shipper, id } = await paidLoad();
    expect((await editAddresses(shipper.token, id, { dropoff: NEW_DROPOFF })).statusCode).toBe(200);
    const second = await editAddresses(shipper.token, id, { pickup: NEW_PICKUP });
    expect(second.statusCode).toBe(200);
    expect(second.json<Load>().addressEditsLeft).toBe(0);
    const before = await loadRow(id);

    expectApiError(
      await editAddresses(shipper.token, id, {
        dropoff: { address: "Rua E, 5", lat: -23, lng: -43.3 },
      }),
      409,
      "address_edits_exhausted",
    );

    expect(await loadRow(id)).toEqual(before);
    expect(await editRows(id)).toHaveLength(2);
    const seen = await getLoad(shipper.token, id);
    expect(seen).toMatchObject({ addressEditsLeft: 0, dropoff: NEW_DROPOFF, pickup: NEW_PICKUP });
    expect(seen.timeline.filter(({ kind }) => kind === "address_edited")).toHaveLength(2);
  });
});

describe("addresses locked during tracking (AC-06.3)", () => {
  it("AC-06.3 refuses a correction in tracking with 409 addresses_locked", async () => {
    const { shipper, id } = await trackedLoad();
    const before = await loadRow(id);

    expectApiError(
      await editAddresses(shipper.token, id, { dropoff: NEW_DROPOFF }),
      409,
      "addresses_locked",
    );

    expect(await loadRow(id)).toEqual(before);
    expect(await editRows(id)).toHaveLength(0);
  });

  it("AC-06.3 refuses in the database an address change in tracking", async () => {
    const { id } = await trackedLoad();

    await expect(
      testApp.db
        .update(loads)
        .set({
          dropoffAddress: NEW_DROPOFF.address,
          dropoffLat: NEW_DROPOFF.lat,
          dropoffLng: NEW_DROPOFF.lng,
          addressEdits: 1,
        })
        .where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_address_edit_guard" } });
  });

  it("AC-06.3 refuses in the database an address change without incrementing address_edits", async () => {
    const { id } = await paidLoad();

    await expect(
      testApp.db.update(loads).set({ dropoffAddress: NEW_DROPOFF.address }).where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_address_edit_guard" } });
    await expect(
      testApp.db.update(loads).set({ addressEdits: 1 }).where(eq(loads.id, id)),
    ).rejects.toMatchObject({ cause: { constraint_name: "loads_address_edit_guard" } });
  });

  it("AC-06.3 refuses in the database changing or deleting an address edit history row", async () => {
    const { shipper, id } = await paidLoad();
    expect((await editAddresses(shipper.token, id, { dropoff: NEW_DROPOFF })).statusCode).toBe(200);
    const [row] = await editRows(id);
    expect(row).toBeDefined();

    await expect(
      testApp.db
        .update(loadAddressEdits)
        .set({ toAddress: "Rua X, 9" })
        .where(eq(loadAddressEdits.id, row?.id ?? "")),
    ).rejects.toMatchObject({ cause: { constraint_name: "load_address_edits_append_only" } });
    await expect(
      testApp.db.delete(loadAddressEdits).where(eq(loadAddressEdits.id, row?.id ?? "")),
    ).rejects.toMatchObject({ cause: { constraint_name: "load_address_edits_append_only" } });
  });

  it("AC-06.3 leaves only valid states when a correction races the tracking start", async () => {
    const { shipper, driver, id } = await linkedLoad();

    const [edited, started] = await Promise.all([
      editAddresses(shipper.token, id, { dropoff: NEW_DROPOFF }),
      startTracking(driver.token, id),
    ]);

    expect(started.statusCode).toBe(200);
    expect([200, 409]).toContain(edited.statusCode);
    const row = await loadRow(id);
    expect(row?.status).toBe("tracking");
    expect(row?.trackingStartedAt).not.toBeNull();
    if (edited.statusCode === 200) {
      expect(row).toMatchObject({
        dropoffAddress: NEW_DROPOFF.address,
        dropoffLat: NEW_DROPOFF.lat,
        dropoffLng: NEW_DROPOFF.lng,
        addressEdits: 1,
      });
      expect(await editRows(id)).toHaveLength(1);
    } else {
      expectApiError(edited, 409, "addresses_locked");
      expect(row).toMatchObject({
        dropoffAddress: OLD_DROPOFF.address,
        dropoffLat: OLD_DROPOFF.lat,
        dropoffLng: OLD_DROPOFF.lng,
        addressEdits: 0,
      });
      expect(await editRows(id)).toHaveLength(0);
    }
  });
});

describe("the driver sees what changed (AC-06.4)", () => {
  it("AC-06.4 shows corrections made after the link and hides them from a driver who links later", async () => {
    const { shipper, id, code } = await paidLoad();
    const first = await newUser("driver");
    expect((await link(first.token, code)).statusCode).toBe(200);
    expect((await readDriverLoad(first.token)).load?.addressChanges).toEqual([]);

    expect((await editAddresses(shipper.token, id, { dropoff: NEW_DROPOFF })).statusCode).toBe(200);

    const [history] = await editRows(id);
    const firstView = (await readDriverLoad(first.token)).load;
    expect(firstView).toMatchObject({
      id,
      status: "linked",
      dropoff: NEW_DROPOFF,
      addressChanges: [
        {
          field: "dropoff",
          from: OLD_DROPOFF,
          to: NEW_DROPOFF,
          at: history?.createdAt.toISOString(),
        },
      ],
    });

    const released = await release(shipper.token, id);
    expect(released.statusCode).toBe(200);
    const newCode = (await getLoad(shipper.token, id)).code ?? "";
    const second = await newUser("driver");
    expect((await link(second.token, newCode)).statusCode).toBe(200);

    const secondView = (await readDriverLoad(second.token)).load;
    expect(secondView).toMatchObject({
      id,
      status: "linked",
      dropoff: NEW_DROPOFF,
      addressChanges: [],
    });
  });
});
