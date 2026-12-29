import { randomInt, randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { CODE_ALPHABET, CURRENT_TRACKING_CONSENT_VERSION, RULES } from "@rastreio/shared";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { BanService } from "../auth/ban.service.js";
import { PASSWORD_RESET_SUBJECT } from "../auth/password-reset.mail.js";
import { DEFAULT_APP_URL, type Env } from "../config/env.js";
import { DatabaseService } from "../db/database.service.js";
import {
  driverWalletEntries,
  loadAddressEdits,
  loadCodes,
  loads,
  notificationOutbox,
  rewardHolds,
  users,
} from "../db/schema.js";
import { Mailer } from "../mail/mailer.js";
import { MemoryMailer } from "../mail/memory.mailer.js";
import {
  createUserWithSession,
  inject,
  insertLoad,
  mailsTo,
  markAccountDeleted,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { NotificationOutboxService } from "./notification-outbox.service.js";
import { notificationSubject } from "./notification-texts.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await testApp.app.close();
});

class Rollback extends Error {}

const service = () => testApp.app.get(NotificationOutboxService);

function memoryMailer(): MemoryMailer {
  const mailer = testApp.app.get(Mailer);
  if (!(mailer instanceof MemoryMailer)) {
    throw new Error("The test app must use MAIL_TRANSPORT=memory");
  }
  return mailer;
}

function call(token: string, method: "GET" | "POST" | "PATCH", url: string, payload?: object) {
  const headers = { authorization: `Bearer ${token}` };
  return inject(testApp.app, { method, url, headers, payload });
}

const newUser = (role: "shipper" | "driver") => createUserWithSession(testApp.app, { role });

const randomCode = () =>
  Array.from({ length: RULES.CODE_LENGTH }, () =>
    CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length)),
  ).join("");

const outboxForLoad = (loadId: string) =>
  testApp.db
    .select()
    .from(notificationOutbox)
    .where(eq(notificationOutbox.loadId, loadId))
    .orderBy(asc(notificationOutbox.kind));

const outboxRow = async (id: string) =>
  (await testApp.db.select().from(notificationOutbox).where(eq(notificationOutbox.id, id)))[0];

/** A paid load with an active code, ready to be linked. */
async function paidLoad() {
  const shipper = await newUser("shipper");
  const loadId = await insertLoad(testApp.db, { shipperId: shipper.user.id, status: "paid" });
  const code = randomCode();
  await testApp.db.insert(loadCodes).values({
    loadId,
    code,
    expiresAt: sql`now() + interval '1 day'`,
  });
  return { shipper, loadId, code };
}

const link = (token: string, code: string) => call(token, "POST", "/driver/load", { code });

const startTracking = (token: string, loadId: string) =>
  call(token, "POST", `/driver/loads/${loadId}/tracking`, {
    consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
  });

const editAddresses = (token: string, loadId: string, payload: object) =>
  call(token, "PATCH", `/loads/${loadId}/addresses`, payload);

const closeLoad = (token: string, loadId: string) => call(token, "POST", `/loads/${loadId}/close`);

const cancelLoad = (token: string, loadId: string) =>
  call(token, "POST", `/loads/${loadId}/cancel`);

const releaseDriver = (token: string, loadId: string) =>
  call(token, "POST", `/loads/${loadId}/release-driver`);

const interrupt = (token: string, loadId: string) =>
  call(token, "POST", `/driver/loads/${loadId}/interrupt`);

/** Test-only time travel with triggers off (wallet tests use the same trick). */
async function makeDue(rowId: string): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx
      .update(notificationOutbox)
      .set({ nextAttemptAt: sql`now() - interval '1 second'` })
      .where(eq(notificationOutbox.id, rowId));
  });
}

/** Test-only: moves the pending rows of a load far into the future so other tests do not drain them. */
async function deferPending(loadId: string): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx
      .update(notificationOutbox)
      .set({ nextAttemptAt: sql`now() + interval '1 hour'` })
      .where(and(eq(notificationOutbox.loadId, loadId), eq(notificationOutbox.status, "pending")));
  });
}

async function ageReward(loadId: string, availableAt: ReturnType<typeof sql>): Promise<void> {
  await testApp.db.transaction(async (tx) => {
    await tx.execute(sql`set local session_replication_role = replica`);
    await tx
      .update(driverWalletEntries)
      .set({ availableAt })
      .where(eq(driverWalletEntries.loadId, loadId));
  });
}

/** Directly enqueues a pending row and returns its id. */
async function enqueue(
  userId: string,
  loadId: string,
  kind: "driver_linked" | "tracking_started" = "driver_linked",
): Promise<string> {
  const [row] = await testApp.db
    .insert(notificationOutbox)
    .values({
      userId,
      kind,
      loadId,
      dedupeKey: `${kind}:${loadId}:${userId}:${randomUUID()}`,
    })
    .returning({ id: notificationOutbox.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function newOutbox(mailer: Mailer): NotificationOutboxService {
  const config = {
    get: (key: string) => (key === "SUPPORT_EMAIL" ? "suporte@example.com" : DEFAULT_APP_URL),
  } as unknown as ConfigService<Env, true>;
  return new NotificationOutboxService(testApp.app.get(DatabaseService), mailer, config);
}

describe("notifications: events (AC-08.1)", () => {
  it("AC-08.1 enqueues the right kind for the right user along the load journey, once per event", async () => {
    const { shipper, loadId, code } = await paidLoad();
    const driver = await newUser("driver");

    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect(await outboxForLoad(loadId)).toMatchObject([
      { kind: "driver_linked", userId: shipper.user.id, status: "pending", attempts: 0 },
    ]);

    // Two changed points in one correction share created_at: one address_edited, not two.
    const edited = await editAddresses(shipper.token, loadId, {
      pickup: { address: "Rua C, 3", lat: -23.6, lng: -46.7 },
      dropoff: { address: "Rua D, 4", lat: -22.95, lng: -43.25 },
    });
    expect(edited.statusCode).toBe(200);
    const edits = await testApp.db
      .select()
      .from(loadAddressEdits)
      .where(eq(loadAddressEdits.loadId, loadId));
    expect(edits).toHaveLength(2);
    expect(edits[0]?.createdAt.getTime()).toBe(edits[1]?.createdAt.getTime());
    expect(
      (await outboxForLoad(loadId)).filter((row) => row.kind === "address_edited"),
    ).toMatchObject([{ kind: "address_edited", userId: driver.user.id }]);

    expect((await startTracking(driver.token, loadId)).statusCode).toBe(200);
    expect((await closeLoad(shipper.token, loadId)).statusCode).toBe(200);

    expect(
      (await outboxForLoad(loadId)).map(({ kind, userId, loadId: rowLoad }) => ({
        kind,
        userId,
        loadId: rowLoad,
      })),
    ).toEqual([
      { kind: "address_edited", userId: driver.user.id, loadId },
      { kind: "driver_linked", userId: shipper.user.id, loadId },
      { kind: "load_completed", userId: shipper.user.id, loadId },
      { kind: "reward_pending", userId: driver.user.id, loadId },
      { kind: "tracking_started", userId: shipper.user.id, loadId },
    ]);
  });

  it("AC-08.1 address edits without a linked driver and completion paths notify nobody extra", async () => {
    const shipper = await newUser("shipper");
    const paid = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    expect(
      (
        await editAddresses(shipper.token, paid, {
          dropoff: { address: "Rua Nova, 9", lat: -22.9, lng: -43.2 },
        })
      ).statusCode,
    ).toBe(200);
    expect(await outboxForLoad(paid)).toEqual([]);

    // Unproven delivery: the shipper gets load_unproven, no completion nor reward.
    const driver = await newUser("driver");
    const trackedId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "tracking",
    });
    expect(await outboxForLoad(trackedId)).toEqual([]);
    expect((await interrupt(driver.token, trackedId)).statusCode).toBe(200);
    expect(await outboxForLoad(trackedId)).toMatchObject([
      { kind: "load_unproven", userId: shipper.user.id, loadId: trackedId },
    ]);
  });

  it("AC-08.1 notifies the linked driver when the shipper cancels the load", async () => {
    const { shipper, loadId, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect((await cancelLoad(shipper.token, loadId)).statusCode).toBe(200);

    expect((await outboxForLoad(loadId)).map(({ kind, userId }) => ({ kind, userId }))).toEqual([
      { kind: "driver_linked", userId: shipper.user.id },
      { kind: "load_cancelled", userId: driver.user.id },
    ]);

    await service().drain();
    const messages = mailsTo(testApp.app, driver.email);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      subject: notificationSubject("load_cancelled"),
      to: driver.email,
    });
    expect(messages[0]?.text).toContain("cancelada pelo embarcador");
    expect(messages[0]?.text).toContain("O código desta carga não funciona mais.");
  });

  it("AC-08.1 cancelling a paid load with no driver enqueues nothing for drivers", async () => {
    const { shipper, loadId } = await paidLoad();
    expect((await cancelLoad(shipper.token, loadId)).statusCode).toBe(200);

    expect(await outboxForLoad(loadId)).toEqual([]);
  });

  it("AC-08.1 addresses the still-linked driver once and skips the row after a release", async () => {
    const { shipper, loadId, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect(
      (
        await editAddresses(shipper.token, loadId, {
          dropoff: { address: "Rua Nova, 9", lat: -22.9, lng: -43.2 },
        })
      ).statusCode,
    ).toBe(200);
    const [editRow] = (await outboxForLoad(loadId)).filter((row) => row.kind === "address_edited");
    if (!editRow) throw new Error("the address edit must enqueue a row");
    expect(editRow).toMatchObject({ userId: driver.user.id, status: "pending" });

    // Released before the drain: the row no longer belongs to the load's current driver.
    expect((await releaseDriver(shipper.token, loadId)).statusCode).toBe(200);
    await service().drain();

    expect(await outboxRow(editRow.id)).toMatchObject({
      status: "failed",
      attempts: 0,
      sentAt: null,
    });
    const subjects = mailsTo(testApp.app, driver.email).map((message) => message.subject);
    expect(subjects).not.toContain(notificationSubject("address_edited"));
    expect(subjects).toContain(notificationSubject("driver_released"));
  });

  it("AC-08.2 sends address_edited to the linked driver", async () => {
    const { shipper, loadId, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect(
      (
        await editAddresses(shipper.token, loadId, {
          dropoff: { address: "Rua Nova, 9", lat: -22.9, lng: -43.2 },
        })
      ).statusCode,
    ).toBe(200);
    await service().drain();

    const messages = mailsTo(testApp.app, driver.email);
    expect(messages).toMatchObject([
      { subject: notificationSubject("address_edited"), to: driver.email },
    ]);
  });

  it("AC-08.1 releases the driver and notifies them with driver_released", async () => {
    const { shipper, loadId, code } = await paidLoad();
    const driver = await newUser("driver");
    expect((await link(driver.token, code)).statusCode).toBe(200);
    expect((await releaseDriver(shipper.token, loadId)).statusCode).toBe(200);

    expect((await outboxForLoad(loadId)).map(({ kind, userId }) => ({ kind, userId }))).toEqual([
      { kind: "driver_linked", userId: shipper.user.id },
      { kind: "driver_released", userId: driver.user.id },
    ]);
  });

  it("AC-08.1 notifies the shipper again when a second driver links after the swap", async () => {
    const { shipper, loadId, code } = await paidLoad();
    const first = await newUser("driver");
    expect((await link(first.token, code)).statusCode).toBe(200);
    expect((await releaseDriver(shipper.token, loadId)).statusCode).toBe(200);

    const [fresh] = await testApp.db
      .select({ code: loadCodes.code })
      .from(loadCodes)
      .where(and(eq(loadCodes.loadId, loadId), eq(loadCodes.status, "active")));
    if (!fresh) throw new Error("the swap must issue a new code");
    const second = await newUser("driver");
    expect((await link(second.token, fresh.code)).statusCode).toBe(200);

    const linked = (await outboxForLoad(loadId)).filter((row) => row.kind === "driver_linked");
    expect(linked.map(({ userId }) => userId)).toEqual([shipper.user.id, shipper.user.id]);
  });

  it("AC-08.1 writes the notification in the same transaction and a repeated event does not duplicate", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const rolledBack = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });

    await expect(
      testApp.db.transaction(async (tx) => {
        await tx
          .update(loads)
          .set({ status: "linked", driverId: driver.user.id })
          .where(eq(loads.id, rolledBack));
        const rows = await tx
          .select()
          .from(notificationOutbox)
          .where(eq(notificationOutbox.loadId, rolledBack));
        expect(rows).toMatchObject([{ kind: "driver_linked", userId: shipper.user.id }]);
        throw new Rollback();
      }),
    ).rejects.toBeInstanceOf(Rollback);
    expect(await outboxForLoad(rolledBack)).toEqual([]);

    // Repeat the paid -> linked transition on another load: the same dedupe key does not duplicate.
    const repeated = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    await testApp.db
      .update(loads)
      .set({ status: "linked", driverId: driver.user.id })
      .where(eq(loads.id, repeated));
    expect(await outboxForLoad(repeated)).toHaveLength(1);

    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx.update(loads).set({ status: "paid", driverId: null }).where(eq(loads.id, repeated));
      await tx.execute(sql`set local session_replication_role = origin`);
      await tx
        .update(loads)
        .set({ status: "linked", driverId: driver.user.id })
        .where(eq(loads.id, repeated));
      // Release the driver to keep the one-active-load index quiet for later tests.
      await tx.update(loads).set({ status: "paid", driverId: null }).where(eq(loads.id, repeated));
    });
    expect(await outboxForLoad(repeated)).toMatchObject([{ kind: "driver_linked" }]);
  });
});

describe("notifications: reliable delivery (AC-08.2)", () => {
  it("AC-08.2 sends each due notification once, even with two workers in parallel", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const rowId = await enqueue(shipper.user.id, loadId);

    await Promise.all([service().drain(), service().drain()]);

    const messages = mailsTo(testApp.app, shipper.email);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      subject: notificationSubject("driver_linked"),
      to: shipper.email,
    });
    expect(messages[0]?.text).toContain("http://localhost:8081/");
    expect(await outboxRow(rowId)).toMatchObject({ status: "sent", attempts: 0 });
    expect((await outboxRow(rowId))?.sentAt).toBeInstanceOf(Date);

    await service().drain();
    expect(mailsTo(testApp.app, shipper.email)).toHaveLength(1);
  });

  it("AC-08.2 retries a transport failure with growing wait and then sends", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const rowId = await enqueue(shipper.user.id, loadId);
    const mailer = memoryMailer();
    const original = mailer.send.bind(mailer);
    let failures = 1;
    vi.spyOn(mailer, "send").mockImplementation((message) => {
      if (message.to === shipper.email && failures > 0) {
        failures -= 1;
        return Promise.reject(new Error("smtp down"));
      }
      return original(message);
    });

    await service().drain();

    expect(await outboxRow(rowId)).toMatchObject({ status: "pending", attempts: 1, sentAt: null });
    expect(mailsTo(testApp.app, shipper.email)).toHaveLength(0);
    const [wait] = await testApp.db
      .select({
        seconds: sql<number>`extract(epoch from ${notificationOutbox.nextAttemptAt} - now())::int`,
      })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, rowId));
    expect(wait?.seconds).toBeGreaterThanOrEqual(60);
    expect(wait?.seconds).toBeLessThanOrEqual(125);

    await makeDue(rowId);
    await service().drain();

    expect(await outboxRow(rowId)).toMatchObject({ status: "sent", attempts: 1 });
    expect(mailsTo(testApp.app, shipper.email)).toHaveLength(1);
  });

  it("AC-08.2 counts a send that never settles as a failed attempt with backoff", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const rowId = await enqueue(shipper.user.id, loadId);
    const mailer = memoryMailer();
    const original = mailer.send.bind(mailer);
    vi.spyOn(mailer, "send").mockImplementation((message) => {
      if (message.to === shipper.email) {
        return new Promise<void>(() => {});
      }
      return original(message);
    });

    const outbox = service();
    const previousTimeout = outbox.sendTimeoutMs;
    outbox.sendTimeoutMs = 20;
    try {
      await outbox.drain();
    } finally {
      outbox.sendTimeoutMs = previousTimeout;
    }

    expect(await outboxRow(rowId)).toMatchObject({
      status: "pending",
      attempts: 1,
      sentAt: null,
    });
    expect(mailsTo(testApp.app, shipper.email)).toHaveLength(0);
    const [wait] = await testApp.db
      .select({
        seconds: sql<number>`extract(epoch from ${notificationOutbox.nextAttemptAt} - now())::int`,
      })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.id, rowId));
    expect(wait?.seconds).toBeGreaterThanOrEqual(60);
    expect(wait?.seconds).toBeLessThanOrEqual(125);
  });

  it("AC-08.2 resolves bootstrap while the first outbox send hangs", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const rowId = await enqueue(shipper.user.id, loadId);
    const mailer = new MemoryMailer();
    const sendStarted = deferred();
    const sendFinished = deferred();
    vi.spyOn(mailer, "send").mockImplementation(() => {
      sendStarted.resolve();
      return sendFinished.promise;
    });
    const outbox = newOutbox(mailer);
    outbox.sendTimeoutMs = 60_000;

    try {
      const booted = outbox.onApplicationBootstrap().then(() => "booted" as const);
      const blocked = new Promise<"blocked">((resolve) =>
        setTimeout(() => resolve("blocked"), 500),
      );
      await sendStarted.promise;
      await expect(Promise.race([booted, blocked])).resolves.toBe("booted");
      expect(await outboxRow(rowId)).toMatchObject({ status: "pending", attempts: 0 });
    } finally {
      sendFinished.resolve();
      await outbox.beforeApplicationShutdown();
    }
    expect(await outboxRow(rowId)).toMatchObject({ status: "sent", attempts: 0 });
  });

  it("AC-08.2 stops a drain after the first transport failure and leaves the rest for the next cycle", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const rowIds = [await enqueue(shipper.user.id, loadId), await enqueue(shipper.user.id, loadId)];
    const mailer = memoryMailer();
    const send = vi.spyOn(mailer, "send").mockRejectedValue(new Error("smtp down"));

    await service().drain();

    expect(send).toHaveBeenCalledTimes(1);
    const rows = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(inArray(notificationOutbox.id, rowIds));
    expect(rows.filter((row) => row.status === "pending" && row.attempts === 1)).toHaveLength(1);
    expect(rows.filter((row) => row.status === "pending" && row.attempts === 0)).toHaveLength(1);
    expect(rows.filter((row) => row.status === "sent")).toHaveLength(0);
    await deferPending(loadId);
  });

  it("AC-08.2 stops draining once shutdown is requested without touching the rest of the queue", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const rowIds = [await enqueue(shipper.user.id, loadId), await enqueue(shipper.user.id, loadId)];
    const mailer = new MemoryMailer();
    const sendStarted = deferred();
    const sendFinished = deferred();
    const send = vi.spyOn(mailer, "send").mockImplementation(() => {
      sendStarted.resolve();
      return sendFinished.promise;
    });
    const outbox = newOutbox(mailer);
    outbox.sendTimeoutMs = 60_000;

    const draining = outbox.drain();
    await sendStarted.promise;
    await outbox.beforeApplicationShutdown();
    sendFinished.resolve();
    await draining;

    expect(send).toHaveBeenCalledTimes(1);
    const rows = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(inArray(notificationOutbox.id, rowIds));
    expect(rows.filter((row) => row.status === "sent")).toHaveLength(1);
    expect(rows.filter((row) => row.status === "pending" && row.attempts === 0)).toHaveLength(1);
    await deferPending(loadId);
  });

  it("AC-08.2 fails after 5 attempts and logs only describeError, never the recipient or message", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const rowId = await enqueue(shipper.user.id, loadId);
    const mailer = memoryMailer();
    const original = mailer.send.bind(mailer);
    const send = vi.spyOn(mailer, "send").mockImplementation((message) => {
      if (message.to === shipper.email) {
        return Promise.reject(new Error(`smtp secret refused ${shipper.email}`));
      }
      return original(message);
    });
    const errorLog = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});

    for (let attempt = 1; attempt <= 5; attempt++) {
      await service().drain();
      const current = await outboxRow(rowId);
      if (attempt < 5) {
        expect(current).toMatchObject({
          status: "pending",
          attempts: attempt,
          sentAt: null,
        });
        expect(errorLog.mock.calls.flat().map(String).join("\n")).not.toContain(
          "notification delivery failed",
        );
        await makeDue(rowId);
      } else {
        expect(current).toMatchObject({ status: "failed", attempts: 5, sentAt: null });
      }
    }

    expect(mailsTo(testApp.app, shipper.email)).toHaveLength(0);
    expect(send.mock.calls.filter(([message]) => message.to === shipper.email)).toHaveLength(5);
    const logged = errorLog.mock.calls.flat().map(String).join("\n");
    expect(logged).toContain("notification delivery failed");
    expect(logged).not.toContain(shipper.email);
    expect(logged).not.toContain("smtp secret");

    await service().drain();
    expect(send.mock.calls.filter(([message]) => message.to === shipper.email)).toHaveLength(5);
  });
});

describe("notifications: reward available (AC-08.3)", () => {
  it("AC-08.3 notifies the driver once after the safety period with the exact subject", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    const rewards = await testApp.db
      .select()
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.loadId, loadId));
    expect(rewards).toHaveLength(1);

    await service().scanAvailableRewards();
    expect(
      await testApp.db
        .select()
        .from(notificationOutbox)
        .where(
          and(
            eq(notificationOutbox.loadId, loadId),
            eq(notificationOutbox.kind, "reward_available"),
          ),
        ),
    ).toEqual([]);

    // The safety period ends (test-only time travel, as in wallet tests).
    await ageReward(loadId, sql`now() - interval '1 minute'`);
    await service().scanAvailableRewards();
    await service().scanAvailableRewards();

    const rows = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(
        and(eq(notificationOutbox.loadId, loadId), eq(notificationOutbox.kind, "reward_available")),
      );
    expect(rows).toMatchObject([{ userId: driver.user.id, status: "pending" }]);

    await service().drain();
    const messages = mailsTo(testApp.app, driver.email).filter(
      (message) => message.subject === notificationSubject("reward_available"),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]?.subject).toBe("Seus R$ 7,00 já podem ser sacados");
    expect(messages[0]?.text).toContain("R$ 7,00");
    expect(messages[0]?.text).toContain("http://localhost:8081/");
  });

  it("AC-08.3 ignores rewards whose safety period ended more than 8 days ago", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const oldLoad = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await ageReward(oldLoad, sql`now() - interval '9 days'`);

    await service().scanAvailableRewards();

    expect(
      await testApp.db
        .select()
        .from(notificationOutbox)
        .where(
          and(
            eq(notificationOutbox.loadId, oldLoad),
            eq(notificationOutbox.kind, "reward_available"),
          ),
        ),
    ).toEqual([]);
  });
});

describe("notifications: who does not receive (AC-08.4)", () => {
  it("AC-08.4 skips recipients with notifications off, deleted or banned, and keeps security e-mail", async () => {
    const offShipper = await newUser("shipper");
    await testApp.db
      .update(users)
      .set({ notifyByEmail: false })
      .where(eq(users.id, offShipper.user.id));
    const offDriver = await newUser("driver");
    const offLoad = await insertLoad(testApp.db, {
      shipperId: offShipper.user.id,
      status: "paid",
    });
    await testApp.db
      .update(loads)
      .set({ status: "linked", driverId: offDriver.user.id })
      .where(eq(loads.id, offLoad));

    const deletedShipper = await newUser("shipper");
    const deletedDriver = await newUser("driver");
    const deletedLoad = await insertLoad(testApp.db, {
      shipperId: deletedShipper.user.id,
      status: "paid",
    });
    await markAccountDeleted(testApp.db, deletedShipper.user.id);
    const deletedEmail = `deleted-${deletedShipper.user.id}@invalid`;
    await testApp.db
      .update(loads)
      .set({ status: "linked", driverId: deletedDriver.user.id })
      .where(eq(loads.id, deletedLoad));

    const bannedShipper = await newUser("shipper");
    const bannedDriver = await newUser("driver");
    const bannedLoad = await insertLoad(testApp.db, {
      shipperId: bannedShipper.user.id,
      status: "paid",
    });
    expect(await testApp.app.get(BanService).ban(bannedShipper.user.id, "fraude")).toBe(true);
    await testApp.db
      .update(loads)
      .set({ status: "linked", driverId: bannedDriver.user.id })
      .where(eq(loads.id, bannedLoad));

    const rows = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(
        and(
          eq(notificationOutbox.kind, "driver_linked"),
          inArray(notificationOutbox.loadId, [offLoad, deletedLoad, bannedLoad]),
        ),
      );
    expect(rows).toHaveLength(3);

    await service().drain();

    for (const row of rows) {
      expect(await outboxRow(row.id)).toMatchObject({
        status: "failed",
        attempts: 0,
        sentAt: null,
      });
    }
    const mailer = memoryMailer();
    expect(mailer.sentTo(offShipper.email)).toEqual([]);
    expect(mailer.sentTo(deletedEmail)).toEqual([]);
    expect(mailer.sentTo(bannedShipper.email)).toEqual([]);

    // The password reset e-mail is a security e-mail: it goes out even with the preference off.
    const reset = await inject(testApp.app, {
      method: "POST",
      url: "/auth/password-reset/request",
      payload: { email: offShipper.email },
    });
    expect(reset.statusCode).toBe(202);
    await vi.waitFor(() => {
      expect(
        mailsTo(testApp.app, offShipper.email).some(
          (message) => message.subject === PASSWORD_RESET_SUBJECT,
        ),
      ).toBe(true);
    });
  });
});

describe("notifications: retention", () => {
  it("deletes sent and failed rows older than 30 days and keeps recent and pending rows", async () => {
    const shipper = await newUser("shipper");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      status: "paid",
    });
    const old = new Date(Date.now() - 31 * 86_400_000);
    const recent = new Date(Date.now() - 29 * 86_400_000);
    const inserted = await testApp.db
      .insert(notificationOutbox)
      .values([
        {
          userId: shipper.user.id,
          kind: "driver_linked",
          loadId,
          dedupeKey: `old-sent:${randomUUID()}`,
          status: "sent",
          sentAt: sql`now() - interval '31 days'`,
          createdAt: old,
        },
        {
          userId: shipper.user.id,
          kind: "driver_linked",
          loadId,
          dedupeKey: `old-failed:${randomUUID()}`,
          status: "failed",
          attempts: 5,
          createdAt: old,
        },
        {
          userId: shipper.user.id,
          kind: "driver_linked",
          loadId,
          dedupeKey: `recent-sent:${randomUUID()}`,
          status: "sent",
          sentAt: sql`now() - interval '29 days'`,
          createdAt: recent,
        },
        {
          userId: shipper.user.id,
          kind: "driver_linked",
          loadId,
          dedupeKey: `old-pending:${randomUUID()}`,
          createdAt: old,
        },
      ])
      .returning({ id: notificationOutbox.id, dedupeKey: notificationOutbox.dedupeKey });
    const byPrefix = new Map(inserted.map((row) => [row.dedupeKey.split(":")[0], row.id]));

    await service().purgeOld();

    const remaining = new Set(
      (
        await testApp.db
          .select({ id: notificationOutbox.id })
          .from(notificationOutbox)
          .where(eq(notificationOutbox.loadId, loadId))
      ).map((row) => row.id),
    );
    expect(remaining.has(byPrefix.get("old-sent") ?? "")).toBe(false);
    expect(remaining.has(byPrefix.get("old-failed") ?? "")).toBe(false);
    expect(remaining.has(byPrefix.get("recent-sent") ?? "")).toBe(true);
    expect(remaining.has(byPrefix.get("old-pending") ?? "")).toBe(true);
  });
});
describe("notifications: reward held (AC-27.5)", () => {
  it("AC-27.5 sends one reward_held mail even with notifications off and no address", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "closed",
    });
    await testApp.db.update(loads).set({ name: "NF 4821" }).where(eq(loads.id, loadId));
    await testApp.db
      .update(users)
      .set({ notifyByEmail: false })
      .where(eq(users.id, driver.user.id));
    const [hold] = await testApp.db
      .insert(rewardHolds)
      .values({ loadId, driverId: driver.user.id, reason: "mocked_location" })
      .returning();
    if (!hold) throw new Error("insert returned no row");
    const [row] = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(
        and(eq(notificationOutbox.loadId, loadId), eq(notificationOutbox.kind, "reward_held")),
      );
    if (!row) throw new Error("reward_held row missing");
    // The row was enqueued 2 days ago; the date must come from the effective release, not the row.
    await testApp.db.transaction(async (tx) => {
      await tx.execute(sql`set local session_replication_role = replica`);
      await tx
        .update(notificationOutbox)
        .set({ createdAt: sql`now() - interval '2 days'` })
        .where(eq(notificationOutbox.id, row.id));
    });
    const [dates] = await testApp.db
      .select({
        effective: sql<string>`wallet_entry_available_at(${driverWalletEntries.loadId}, ${driverWalletEntries.availableAt})::text`,
        stale: sql<string>`(now() - interval '2 days' + make_interval(hours => ${RULES.REWARD_REVIEW_HOURS}))::text`,
      })
      .from(driverWalletEntries)
      .where(eq(driverWalletEntries.loadId, loadId));
    if (!dates) throw new Error("reward entry missing");

    await service().drain();
    await service().drain();

    expect(await outboxRow(row.id)).toMatchObject({
      status: "sent",
      attempts: 0,
      sentAt: expect.any(Date),
    });
    const messages = mailsTo(testApp.app, driver.email).filter(
      (message) => message.subject === notificationSubject("reward_held"),
    );
    expect(messages).toHaveLength(1);
    const formatDate = (value: string | Date) =>
      new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        day: "2-digit",
        month: "2-digit",
      }).format(value instanceof Date ? value : new Date(value));
    const expectedDate = formatDate(dates.effective);
    const staleDate = formatDate(dates.stale);
    const text = messages[0]?.text ?? "";
    expect(text).toContain("Carga “NF 4821”");
    expect(text).toContain(expectedDate);
    expect(text).not.toContain(staleDate);
    expect(text).toContain("O prêmio é liberado nessa data se não houver decisão.");
    expect(text).toContain(
      "Se discordar, responda este e-mail ou escreva para suporte@example.com.",
    );
    expect(text).not.toContain("Rua A");
    expect(text).not.toContain("Rua B");
    expect(text).not.toContain("-23.55");
    expect(text).not.toContain("-46.63");
  });

  it("AC-27.5 omits the date when the load is not completed and has no reward yet", async () => {
    const shipper = await newUser("shipper");
    const driver = await newUser("driver");
    const loadId = await insertLoad(testApp.db, {
      shipperId: shipper.user.id,
      driverId: driver.user.id,
      status: "tracking",
    });
    await testApp.db.update(loads).set({ name: "NF 9000" }).where(eq(loads.id, loadId));
    const [hold] = await testApp.db
      .insert(rewardHolds)
      .values({ loadId, driverId: driver.user.id, reason: "pix_returned" })
      .returning();
    if (!hold) throw new Error("insert returned no row");
    const [row] = await testApp.db
      .select()
      .from(notificationOutbox)
      .where(
        and(eq(notificationOutbox.loadId, loadId), eq(notificationOutbox.kind, "reward_held")),
      );
    if (!row) throw new Error("reward_held row missing");

    await service().drain();
    const messages = mailsTo(testApp.app, driver.email).filter(
      (message) => message.subject === notificationSubject("reward_held"),
    );
    expect(messages).toHaveLength(1);
    const text = messages[0]?.text ?? "";
    expect(text).toContain("Carga “NF 9000” está com o prêmio em análise.");
    expect(text).toContain(
      "Se a carga for concluída, o prêmio fica em análise e é liberado 7 dias depois da conclusão se não houver decisão.",
    );
    expect(text).toContain(
      "Se discordar, responda este e-mail ou escreva para suporte@example.com.",
    );
    expect(text).not.toMatch(/\b\d{2}\/\d{2}\b/);
    expect(text).not.toContain("Rua A");
    expect(text).not.toContain("Rua B");
    expect(text).not.toContain("-23.55");
    expect(text).not.toContain("-46.63");
  });
});
