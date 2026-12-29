import { randomInt, randomUUID } from "node:crypto";
import { CODE_ALPHABET, RULES } from "@rastreio/shared";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { installationHash } from "../auth/installation-hash.js";
import {
  driverWalletEntries,
  fraudFlags,
  LOAD_CODE_REVOKERS,
  loadCodes,
  loads,
  reserveFundEntries,
  rewardHolds,
  shipperCreditBalances,
  shipperCreditEntries,
  trackingPoints,
  userDevices,
  withdrawals,
} from "../db/schema.js";
import { TEST_THROTTLE_KEY_SECRET } from "../db/test-database.js";
import { createUserWithSession, inject, insertLoad } from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { FraudFlagsService } from "./fraud-flags.service.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });
const constraint = (name: string) => ({ cause: { constraint_name: name } });
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");

function randomCode(): string {
  return Array.from({ length: RULES.CODE_LENGTH }, () =>
    CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length)),
  ).join("");
}

/** Money tables must not change when the fraud task runs. */
async function moneySnapshot() {
  const [wallet, credits, creditEntries, reserve, withdrawalRows] = await Promise.all([
    testApp.db.select().from(driverWalletEntries).orderBy(asc(driverWalletEntries.id)),
    testApp.db.select().from(shipperCreditBalances).orderBy(asc(shipperCreditBalances.shipperId)),
    testApp.db.select().from(shipperCreditEntries).orderBy(asc(shipperCreditEntries.id)),
    testApp.db.select().from(reserveFundEntries).orderBy(asc(reserveFundEntries.id)),
    testApp.db.select().from(withdrawals).orderBy(asc(withdrawals.id)),
  ]);
  return { wallet, credits, creditEntries, reserve, withdrawalRows };
}

describe("daily fraud signals (AC-09.6)", () => {
  it("AC-09.6 records the five signals once from synthetic data and changes no money", async () => {
    const loadIds: string[] = [];
    const userIds: string[] = [];

    async function trackedLoad() {
      const shipper = await newUser("shipper");
      const driver = await newUser("driver");
      userIds.push(driver.user.id);
      const id = await insertLoad(testApp.db, {
        shipperId: shipper.user.id,
        driverId: driver.user.id,
        status: "tracking",
      });
      loadIds.push(id);
      const [row] = await testApp.db
        .select({ startedAt: loads.trackingStartedAt })
        .from(loads)
        .where(eq(loads.id, id));
      if (!row?.startedAt) throw new Error("tracking load without tracking start");
      return { driver, id, startedAt: row.startedAt };
    }

    async function deliver(token: string, loadId: string, takenAt: string, isMocked: boolean) {
      const res = await inject(testApp.app, {
        method: "POST",
        url: `/driver/loads/${loadId}/receipt`,
        headers: { authorization: `Bearer ${token}` },
        payload: { takenAt, lat: -22.9, lng: -43.2, isMocked, photoBase64: JPEG },
      });
      expect(res.statusCode).toBe(200);
    }

    // mocked_location from a mocked receipt (closed 30 min after tracking started).
    const mockedTrip = await trackedLoad();
    const mockedLoadId = mockedTrip.id;
    await deliver(
      mockedTrip.driver.token,
      mockedLoadId,
      new Date(mockedTrip.startedAt.getTime() + 30 * 60_000).toISOString(),
      true,
    );

    // mocked_location from more than 20% of the points mocked (1 of 4 = 25%).
    const pointsPair = { shipper: await newUser("shipper"), driver: await newUser("driver") };
    userIds.push(pointsPair.driver.user.id);
    const pointsLoadId = await insertLoad(testApp.db, {
      shipperId: pointsPair.shipper.user.id,
      driverId: pointsPair.driver.user.id,
      status: "closed",
    });
    loadIds.push(pointsLoadId);
    const pointsBase = Date.now() - 50 * 60_000;
    await testApp.db.insert(trackingPoints).values(
      [0, 1, 2, 3].map((index) => ({
        loadId: pointsLoadId,
        recordedAt: new Date(pointsBase + index * 60_000),
        lat: -23.55,
        lng: -46.63,
        isMocked: index === 0,
      })),
    );

    // 1 of 5 mocked (exactly 20%) is not above the threshold: no signal.
    const thresholdPair = { shipper: await newUser("shipper"), driver: await newUser("driver") };
    userIds.push(thresholdPair.driver.user.id);
    const thresholdLoadId = await insertLoad(testApp.db, {
      shipperId: thresholdPair.shipper.user.id,
      driverId: thresholdPair.driver.user.id,
      status: "closed",
    });
    loadIds.push(thresholdLoadId);
    await testApp.db.insert(trackingPoints).values(
      [0, 1, 2, 3, 4].map((index) => ({
        loadId: thresholdLoadId,
        recordedAt: new Date(pointsBase + index * 60_000),
        lat: -23.55,
        lng: -46.63,
        isMocked: index === 0,
      })),
    );

    // fast_receipt: receipt 5 minutes after tracking started.
    const fastTrip = await trackedLoad();
    const fastLoadId = fastTrip.id;
    await deliver(
      fastTrip.driver.token,
      fastLoadId,
      new Date(fastTrip.startedAt.getTime() + 5 * 60_000).toISOString(),
      false,
    );

    // short_trip: completed by receipt, with a tracked distance under 20% of the straight line.
    const shortTripPair = await trackedLoad();
    const shortLoadId = shortTripPair.id;
    await testApp.db.insert(trackingPoints).values({
      loadId: shortLoadId,
      recordedAt: new Date(Date.now() - 30 * 60_000),
      lat: -22.9,
      lng: -43.2,
    });
    await deliver(shortTripPair.driver.token, shortLoadId, new Date().toISOString(), false);

    // short_trip without a single tracked point: no_points.
    const noPointsTrip = await trackedLoad();
    const noPointsLoadId = noPointsTrip.id;
    await deliver(noPointsTrip.driver.token, noPointsLoadId, new Date().toISOString(), false);

    // repeated_pair: same shipper and driver in 5 completed loads within 30 days.
    const pairShipper = await newUser("shipper");
    const pairDriver = await newUser("driver");
    userIds.push(pairDriver.user.id);
    for (let index = 0; index < RULES.FRAUD_REPEATED_PAIR_LOADS; index++) {
      const id = await insertLoad(testApp.db, {
        shipperId: pairShipper.user.id,
        driverId: pairDriver.user.id,
        status: "closed",
      });
      loadIds.push(id);
    }

    // many_releases: 3 revoked codes used by the same driver within 7 days.
    const releasesDriver = await newUser("driver");
    userIds.push(releasesDriver.user.id);
    const releasesShipper = await newUser("shipper");
    const releasesLoadId = await insertLoad(testApp.db, {
      shipperId: releasesShipper.user.id,
      status: "paid",
    });
    loadIds.push(releasesLoadId);
    await testApp.db.insert(loadCodes).values(
      Array.from({ length: RULES.FRAUD_RELEASES }, (_, index) => ({
        loadId: releasesLoadId,
        code: randomCode(),
        status: "revoked" as const,
        expiresAt: sql`now() + interval '10 days'`,
        usedAt: sql`now() - interval '2 days'`,
        usedBy: releasesDriver.user.id,
        revokedAt: sql`now() - make_interval(hours => ${index + 1})`,
        revokedBy: LOAD_CODE_REVOKERS[index % LOAD_CODE_REVOKERS.length] ?? "idle",
      })),
    );

    const before = await moneySnapshot();
    const service = testApp.app.get(FraudFlagsService);
    const flags = () =>
      testApp.db
        .select()
        .from(fraudFlags)
        .where(or(inArray(fraudFlags.loadId, loadIds), inArray(fraudFlags.userId, userIds)))
        .orderBy(asc(fraudFlags.id));

    await service.run();
    const first = await flags();
    await service.run();
    const second = await flags();

    expect(second).toEqual(first);
    expect(first.map((flag) => flag.kind).sort()).toEqual([
      "fast_receipt",
      "many_releases",
      "mocked_location",
      "mocked_location",
      "repeated_pair",
      "short_trip",
      "short_trip",
      "short_trip",
      "short_trip",
    ]);
    expect(first.filter((flag) => flag.details === null)).toEqual([]);

    const mockedReceipt = first.find(
      (flag) => flag.kind === "mocked_location" && flag.loadId === mockedLoadId,
    );
    expect(mockedReceipt?.details).toEqual({
      receiptMocked: true,
      mockedPoints: 0,
      totalPoints: 0,
    });
    const mockedPoints = first.find(
      (flag) => flag.kind === "mocked_location" && flag.loadId === pointsLoadId,
    );
    expect(mockedPoints?.details).toEqual({
      receiptMocked: false,
      mockedPoints: 1,
      totalPoints: 4,
    });
    expect(
      first.some((flag) => flag.kind === "mocked_location" && flag.loadId === thresholdLoadId),
    ).toBe(false);
    expect(first.find((flag) => flag.kind === "fast_receipt")?.loadId).toBe(fastLoadId);
    expect(first.find((flag) => flag.kind === "fast_receipt")?.details).toEqual({ seconds: 300 });
    const shortTrips = first.filter((flag) => flag.kind === "short_trip");
    const shortTrip = shortTrips.find((flag) => flag.loadId === shortLoadId);
    expect(shortTrip?.details).toMatchObject({ trackedMeters: 0 });
    expect(shortTrip?.details).not.toHaveProperty("reason");
    const noPoints = shortTrips.find((flag) => flag.loadId === noPointsLoadId);
    expect(noPoints?.details).toMatchObject({ trackedMeters: 0, reason: "no_points" });
    const repeated = first.find((flag) => flag.kind === "repeated_pair");
    expect(repeated).toMatchObject({
      loadId: null,
      userId: pairDriver.user.id,
      otherUserId: pairShipper.user.id,
      details: { loads: 5 },
    });
    const releases = first.find((flag) => flag.kind === "many_releases");
    expect(releases).toMatchObject({
      loadId: null,
      userId: releasesDriver.user.id,
      otherUserId: null,
      details: { releases: 3 },
    });

    expect(await moneySnapshot()).toEqual(before);

    const stored = first[0];
    if (!stored) throw new Error("no fraud flag stored");
    await expect(
      testApp.db
        .update(fraudFlags)
        .set({ dedupeKey: `changed-${stored.id}` })
        .where(eq(fraudFlags.id, stored.id)),
    ).rejects.toMatchObject(constraint("fraud_flags_append_only"));
    await expect(
      testApp.db.delete(fraudFlags).where(eq(fraudFlags.id, stored.id)),
    ).rejects.toMatchObject(constraint("fraud_flags_append_only"));
  });

  it("AC-27.3 the daily mocked_location flag holds the reward of the completed load", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await testApp.db.insert(trackingPoints).values({
      loadId,
      recordedAt: new Date(Date.now() - 40 * 60_000),
      lat: -23.55,
      lng: -46.63,
      isMocked: true,
    });

    await testApp.app.get(FraudFlagsService).run();

    const flags = await testApp.db.select().from(fraudFlags).where(eq(fraudFlags.loadId, loadId));
    expect(flags.map((flag) => flag.kind)).toEqual(["mocked_location"]);
    expect(
      await testApp.db
        .select()
        .from(rewardHolds)
        .where(and(eq(rewardHolds.loadId, loadId), eq(rewardHolds.reason, "mocked_location"))),
    ).toMatchObject([{ driverId: driver.user.id }]);
  });

  it("AC-09.6 still scans a load closed 9 days ago by a late receipt upload", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.execute(
        sql`update loads set closed_at = now() - interval '9 days', tracking_started_at = now() - interval '10 days', closed_by = 'receipt' where id = ${loadId}`,
      );
    });

    await testApp.app.get(FraudFlagsService).run();

    const rows = await testApp.db.select().from(fraudFlags).where(eq(fraudFlags.loadId, loadId));
    expect(rows).toMatchObject([
      {
        kind: "short_trip",
        details: { trackedMeters: 0, reason: "no_points" },
      },
    ]);
  });

  it("AC-17.3 records one shared_device alert for three accounts on one device, once per month", async () => {
    const installationId = randomUUID();
    const accounts = await Promise.all([newUser("shipper"), newUser("shipper"), newUser("driver")]);
    for (const account of accounts) {
      await testApp.db.insert(userDevices).values({
        userId: account.user.id,
        installationId,
        platform: "web",
        appVersion: "1.2.3",
        osVersion: "web",
      });
    }

    const twoAccountsInstallation = randomUUID();
    const twoAccounts = await Promise.all([newUser("shipper"), newUser("driver")]);
    for (const account of twoAccounts) {
      await testApp.db.insert(userDevices).values({
        userId: account.user.id,
        installationId: twoAccountsInstallation,
      });
    }

    // Three accounts, but one was last seen more than 30 days ago: below the window.
    const staleInstallation = randomUUID();
    const staleAccounts = await Promise.all([
      newUser("shipper"),
      newUser("driver"),
      newUser("driver"),
    ]);
    for (const [index, account] of staleAccounts.entries()) {
      const old = new Date(Date.now() - (index === 0 ? 31 : 1) * 24 * 60 * 60_000);
      await testApp.db.insert(userDevices).values({
        userId: account.user.id,
        installationId: staleInstallation,
        firstSeenAt: old,
        lastSeenAt: old,
      });
    }

    const service = testApp.app.get(FraudFlagsService);
    await service.run();
    await service.run();

    const sharedFlags = await testApp.db
      .select()
      .from(fraudFlags)
      .where(
        and(
          eq(fraudFlags.kind, "shared_device"),
          inArray(fraudFlags.userId, [
            ...accounts.map((account) => account.user.id),
            ...twoAccounts.map((account) => account.user.id),
            ...staleAccounts.map((account) => account.user.id),
          ]),
        ),
      );
    expect(sharedFlags).toHaveLength(1);
    const hash = installationHash(TEST_THROTTLE_KEY_SECRET, installationId);
    expect(sharedFlags[0]).toMatchObject({
      kind: "shared_device",
      loadId: null,
      otherUserId: null,
      dedupeKey: expect.stringMatching(new RegExp(`^shared_device:${hash}:\\d{4}-\\d{2}$`)),
      details: {
        accounts: 3,
        userIds: accounts
          .map((account) => account.user.id)
          .sort()
          .join(","),
        installationIdShort: installationId.slice(0, 8),
      },
    });
    expect(JSON.stringify(sharedFlags[0])).not.toContain(installationId);
  });

  it("AC-17.3 scans shared devices in bounded pages and stores only the hashed key and short id", async () => {
    const accounts = await Promise.all([newUser("shipper"), newUser("driver"), newUser("shipper")]);
    const installations: string[] = Array.from({ length: 501 }, () => randomUUID()).sort();
    await testApp.db
      .insert(userDevices)
      .values(
        installations.flatMap((installationId) =>
          accounts.map((account) => ({ userId: account.user.id, installationId })),
        ),
      );

    await testApp.app.get(FraudFlagsService).run();

    const [clock] = await testApp.db.execute<{ month: string }>(
      sql`select to_char(date_trunc('month', now()), 'YYYY-MM') as month`,
    );
    if (clock?.month === undefined) throw new Error("query returned no row");
    const month = clock.month;
    const hash = (installationId: string) =>
      installationHash(TEST_THROTTLE_KEY_SECRET, installationId);
    const sample = [installations[0], installations[499], installations[500]].filter(
      (id): id is string => id !== undefined,
    );
    expect(sample).toHaveLength(3);
    const rows = await testApp.db
      .select()
      .from(fraudFlags)
      .where(
        inArray(
          fraudFlags.dedupeKey,
          sample.map((id) => `shared_device:${hash(id)}:${month}`),
        ),
      );
    expect(rows).toHaveLength(3);
    for (const installationId of sample) {
      const row = rows.find(
        (candidate) => candidate.dedupeKey === `shared_device:${hash(installationId)}:${month}`,
      );
      expect(row).toBeDefined();
      if (row === undefined) continue;
      expect(row.kind).toBe("shared_device");
      expect(row.details).toMatchObject({
        accounts: 3,
        installationIdShort: installationId.slice(0, 8),
      });
      expect(JSON.stringify(row)).not.toContain(installationId);
    }
  });
});
