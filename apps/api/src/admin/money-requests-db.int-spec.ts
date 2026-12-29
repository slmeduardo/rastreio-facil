import { randomUUID } from "node:crypto";
import { RULES } from "@rastreio/shared";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../db/database.service.js";
import {
  admins,
  bannedCpfs,
  driverWalletEntries,
  fraudFlags,
  loadOutcomeCorrections,
  loads,
  moneyRequests,
  notificationOutbox,
  pixChargeReversals,
  pixCharges,
  pixPayments,
  reserveFundEntries,
  rewardHoldDecisions,
  rewardHolds,
  shipperCreditBalances,
  shipperCreditEntries,
  users,
} from "../db/schema.js";
import { insertCreditEntry, insertLoad } from "../test/load-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";

/**
 * Database contract of the part 28 money requests (migration 0045): approvals, target validation,
 * money effects, guards and notifications. Each test runs inside a transaction rolled back at the
 * end, so no record leaks into other files sharing `rastreio_test`.
 */

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

class Rollback extends Error {}

async function inRollback(fn: (tx: Database) => Promise<void>): Promise<void> {
  await testApp.db
    .transaction(async (tx) => {
      await fn(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

/** Runs `fn` in a savepoint and asserts the named constraint/trigger failed with that code. */
async function expectDbError(
  tx: Database,
  constraint: string,
  fn: (sp: Database) => Promise<unknown>,
  {
    code = "23514",
    prefix,
  }: {
    code?: string;
    prefix?: string;
  } = {},
): Promise<void> {
  const cause: Record<string, unknown> = { code, constraint_name: constraint };
  if (prefix !== undefined) cause.message = expect.stringContaining(prefix);
  await expect(tx.transaction(async (sp) => fn(sp))).rejects.toMatchObject({ cause });
}

async function newAdmin(tx: Database, role: "superadmin" | "support" = "superadmin") {
  const [admin] = await tx
    .insert(admins)
    .values({
      email: `mr-admin-${randomUUID()}@example.com`,
      passwordHash: "hash",
      role,
    })
    .returning();
  if (!admin) throw new Error("insert returned no row");
  return admin;
}

/** Disables every other active superadmin inside this transaction so the count is exactly one. */
async function singleSuperadmin(tx: Database) {
  const admin = await newAdmin(tx);
  await tx
    .update(admins)
    .set({ disabledAt: sql`now()` })
    .where(and(eq(admins.role, "superadmin"), isNull(admins.disabledAt), ne(admins.id, admin.id)));
  return admin;
}

async function newUser(tx: Database, role: "shipper" | "driver") {
  const [user] = await tx
    .insert(users)
    .values({
      email: `mr-user-${randomUUID()}@example.com`,
      passwordHash: "hash",
      role,
    })
    .returning();
  if (!user) throw new Error("insert returned no row");
  return user;
}

type RequestValues = Omit<
  Partial<typeof moneyRequests.$inferInsert>,
  "requestedBy" | "kind" | "reason"
> &
  Pick<typeof moneyRequests.$inferInsert, "kind" | "reason">;

async function createRequest(tx: Database, requestedBy: string, values: RequestValues) {
  const [row] = await tx
    .insert(moneyRequests)
    .values({ ...values, amountCents: values.amountCents ?? 0, requestedBy })
    .returning();
  if (!row) throw new Error("insert returned no row");
  return row;
}

async function transition(
  tx: Database,
  id: string,
  status: (typeof moneyRequests.$inferSelect)["status"],
  decidedBy: string | null,
  extra: Partial<typeof moneyRequests.$inferInsert> = {},
) {
  const [row] = await tx
    .update(moneyRequests)
    .set({ status, decidedBy, ...extra })
    .where(eq(moneyRequests.id, id))
    .returning();
  if (!row) throw new Error("update returned no row");
  return row;
}

const execute = (tx: Database, id: string, decidedBy: string) =>
  transition(tx, id, "executed", decidedBy);

const chargeOf = async (tx: Database, loadId: string) => {
  const [charge] = await tx.select().from(pixCharges).where(eq(pixCharges.loadId, loadId)).limit(1);
  if (!charge) throw new Error("load has no charge");
  return charge;
};

const randomEndToEndId = () => randomUUID().replaceAll("-", "");

async function fundSum(tx: Database): Promise<number> {
  const [row] = await tx
    .select({ total: sql<string>`coalesce(sum(${reserveFundEntries.amountCents}), 0)::text` })
    .from(reserveFundEntries);
  return Number(row?.total ?? 0);
}

/**
 * Test-only: replaces the reserve ledger with one seed row inside the current transaction (rolled
 * back after the test), so a test can start from an exact fund total.
 */
async function seedReserveFund(tx: Database, totalCents: number, shipperId: string) {
  const seedLoadId = await insertLoad(tx, { shipperId, status: "awaiting_payment" });
  await tx.execute(sql`set local session_replication_role = replica`);
  await tx.execute(sql`delete from reserve_fund_entries`);
  await tx.execute(sql`
    insert into reserve_fund_entries (load_id, kind, amount_cents)
    values (${seedLoadId}, 'load_completion', ${totalCents})
  `);
  await tx.execute(sql`set local session_replication_role = origin`);
  return seedLoadId;
}

async function passTime(tx: Database, statement: ReturnType<typeof sql>) {
  await tx.execute(sql`set local session_replication_role = replica`);
  await tx.execute(statement);
  await tx.execute(sql`set local session_replication_role = origin`);
}

async function holdReward(tx: Database, loadId: string, driverId: string, suffix = "") {
  await tx.insert(fraudFlags).values({
    kind: "mocked_location",
    dedupeKey: `mocked_location:${loadId}${suffix}`,
    loadId,
    userId: driverId,
  });
}

async function insertPayment(
  tx: Database,
  chargeId: string,
  disposition: "applied" | "late" | "duplicate" | "amount_mismatch",
  amountCents: number,
) {
  const endToEndId = randomEndToEndId();
  await tx.insert(pixPayments).values({
    chargeId,
    endToEndId,
    amountCents,
    disposition,
  });
  return endToEndId;
}

async function unprovenLoad(
  tx: Database,
  shipperId: string,
  driverId: string,
  closedAt = sql`now() - interval '10 days'`,
) {
  const loadId = await insertLoad(tx, { shipperId, driverId, status: "tracking" });
  await tx.execute(sql`set local session_replication_role = replica`);
  await tx.execute(sql`
    update loads
    set status = 'closed', outcome = 'unproven_delivery', closed_at = ${closedAt}
    where id = ${loadId}
  `);
  await tx.execute(sql`set local session_replication_role = origin`);
  return loadId;
}

const driverAvailable = async (tx: Database, driverId: string) => {
  const [row] = await tx
    .select({ cents: sql<number>`driver_available_cents(${driverId})::int` })
    .from(loads)
    .limit(1);
  return row?.cents ?? 0;
};

const shipperBalance = async (tx: Database, shipperId: string) => {
  const [row] = await tx
    .select({ cents: shipperCreditBalances.balanceCents })
    .from(shipperCreditBalances)
    .where(eq(shipperCreditBalances.shipperId, shipperId));
  return row?.cents ?? 0;
};

async function banUser(tx: Database, userId: string) {
  await tx
    .update(users)
    .set({ bannedAt: sql`now()`, banReason: "fraude confirmada" })
    .where(eq(users.id, userId));
}

async function deleteUser(tx: Database, userId: string) {
  await tx.execute(sql`
    update users
    set name = null,
        email = 'deleted-' || ${userId}::text || '@invalid',
        password_hash = '!',
        email_verified_at = null,
        password_changed_at = null,
        deleted_at = now()
    where id = ${userId}
  `);
}

async function banCpfOf(tx: Database, userId: string) {
  await tx.insert(bannedCpfs).values({
    cpfHash: randomUUID().replaceAll("-", "").repeat(2),
    sourceUserId: userId,
  });
}

async function spendShipperCredit(tx: Database, shipperId: string, cents: number) {
  const [usedLoad] = await tx
    .insert(loads)
    .values({
      shipperId,
      createRequestId: randomUUID(),
      status: "awaiting_payment",
      creditAppliedCents: cents,
      priceCents: RULES.LOAD_PRICE_CENTS,
      driverRewardCents: RULES.DRIVER_REWARD_CENTS,
      platformShareCents: RULES.PLATFORM_SHARE_CENTS,
      pickupAddress: "Rua A, 1",
      pickupLat: -23.55,
      pickupLng: -46.63,
      dropoffAddress: "Rua B, 2",
      dropoffLat: -22.9,
      dropoffLng: -43.2,
    })
    .returning({ id: loads.id });
  if (!usedLoad) throw new Error("insert returned no row");
  await insertCreditEntry(tx, {
    shipperId,
    loadId: usedLoad.id,
    kind: "applied_to_load",
    amountCents: -cents,
  });
}

describe("money requests approvals (AC-28.1, database)", () => {
  it("AC-28.1 with two superadmins, the author cannot approve or reject; another executes; the author cancels", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const driver = await newUser(tx, "driver");
      const shipper = await newUser(tx, "shipper");
      await seedReserveFund(tx, 5_000, shipper.id);

      const request = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: driver.id,
        amountCents: 1_000,
        reason: "ajuda de custo",
      });
      expect(request).toMatchObject({ status: "pending", notBefore: null, amountCents: 1_000 });

      await expectDbError(
        tx,
        "money_request_self_approval",
        (sp) => execute(sp, request.id, first.id),
        { prefix: "money_request_self_approval:" },
      );
      await expectDbError(
        tx,
        "money_request_self_approval",
        (sp) => transition(sp, request.id, "rejected", first.id),
        { prefix: "money_request_self_approval:" },
      );

      const executed = await execute(tx, request.id, second.id);
      expect(executed).toMatchObject({ status: "executed", decidedBy: second.id });
      expect(executed.decidedAt).toBeInstanceOf(Date);

      const cancellable = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: driver.id,
        amountCents: 500,
        reason: "outra ajuda",
      });
      const cancelled = await transition(tx, cancellable.id, "cancelled", first.id);
      expect(cancelled).toMatchObject({ status: "cancelled", decidedBy: first.id });
    });
  });

  it("AC-28.1 with one active superadmin, the author waits 24 h: early execution is refused, then it executes", async () => {
    await inRollback(async (tx) => {
      const admin = await singleSuperadmin(tx);
      const driver = await newUser(tx, "driver");
      const shipper = await newUser(tx, "shipper");
      await seedReserveFund(tx, 5_000, shipper.id);

      const request = await createRequest(tx, admin.id, {
        kind: "reserve_payout",
        userId: driver.id,
        amountCents: 500,
        reason: "único superadmin",
      });
      expect(request.notBefore).toBeInstanceOf(Date);
      const waitMs = (request.notBefore?.getTime() ?? 0) - request.createdAt.getTime();
      expect(waitMs).toBeGreaterThan(23.9 * 3_600_000);
      expect(waitMs).toBeLessThan(24.1 * 3_600_000);

      await expectDbError(
        tx,
        "money_request_too_early",
        (sp) => execute(sp, request.id, admin.id),
        {
          prefix: "money_request_too_early:",
        },
      );

      await passTime(
        tx,
        sql`update money_requests set not_before = now() - interval '1 minute' where id = ${request.id}`,
      );
      const executed = await execute(tx, request.id, admin.id);
      expect(executed.status).toBe("executed");
    });
  });

  it("AC-28.1 refuses execution after 7 days and only expires an old pending request", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const driver = await newUser(tx, "driver");
      const shipper = await newUser(tx, "shipper");
      await seedReserveFund(tx, 5_000, shipper.id);

      const fresh = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: driver.id,
        amountCents: 500,
        reason: "ainda fresca",
      });
      await expectDbError(
        tx,
        "money_request_too_early",
        (sp) => transition(sp, fresh.id, "expired", null),
        {
          prefix: "money_request_too_early:",
        },
      );

      const otherDriver = await newUser(tx, "driver");
      const old = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: otherDriver.id,
        amountCents: 500,
        reason: "vencida",
      });
      await passTime(
        tx,
        sql`update money_requests set created_at = now() - interval '8 days' where id = ${old.id}`,
      );
      await expectDbError(tx, "money_request_expired", (sp) => execute(sp, old.id, second.id), {
        prefix: "money_request_expired:",
      });
      const expired = await transition(tx, old.id, "expired", null);
      expect(expired).toMatchObject({ status: "expired", decidedBy: null });
      expect(expired.decidedAt).toBeInstanceOf(Date);
    });
  });

  it("AC-28.1 refuses changes, DELETE and TRUNCATE after a final state and refuses invalid requesters", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const support = await newAdmin(tx, "support");
      const disabled = await newAdmin(tx);
      await tx.update(admins).set({ disabledAt: sql`now()` }).where(eq(admins.id, disabled.id));
      const driver = await newUser(tx, "driver");
      const shipper = await newUser(tx, "shipper");
      await seedReserveFund(tx, 5_000, shipper.id);

      await expectDbError(
        tx,
        "money_request_invalid_requester",
        (sp) =>
          sp.insert(moneyRequests).values({
            kind: "reserve_payout",
            amountCents: 500,
            userId: driver.id,
            reason: "sem permissão",
            requestedBy: support.id,
          }),
        { prefix: "money_request_invalid_requester:" },
      );
      await expectDbError(
        tx,
        "money_request_invalid_requester",
        (sp) =>
          sp.insert(moneyRequests).values({
            kind: "reserve_payout",
            amountCents: 500,
            userId: driver.id,
            reason: "desativado",
            requestedBy: disabled.id,
          }),
        { prefix: "money_request_invalid_requester:" },
      );

      const request = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: driver.id,
        amountCents: 500,
        reason: "cancelar",
      });
      await expectDbError(
        tx,
        "money_request_invalid_decider",
        (sp) => execute(sp, request.id, disabled.id),
        { prefix: "money_request_invalid_decider:" },
      );
      const rejected = await transition(tx, request.id, "rejected", second.id);
      expect(rejected.status).toBe("rejected");

      await expectDbError(
        tx,
        "money_request_not_pending",
        (sp) => transition(sp, request.id, "cancelled", first.id),
        { prefix: "money_request_not_pending:" },
      );
      await expectDbError(
        tx,
        "money_request_not_pending",
        (sp) =>
          sp.update(moneyRequests).set({ reason: "outro" }).where(eq(moneyRequests.id, request.id)),
        { prefix: "money_request_not_pending:" },
      );
      await expectDbError(tx, "money_requests_no_delete", (sp) =>
        sp.delete(moneyRequests).where(eq(moneyRequests.id, request.id)),
      );
      // TRUNCATE CASCADE may hit another financial table's no_truncate trigger first; either way
      // the truncate is refused.
      await expect(
        tx.transaction((sp) => sp.execute(sql`truncate money_requests cascade`)),
      ).rejects.toMatchObject({
        cause: { code: "23514", constraint_name: expect.stringMatching(/_no_truncate$/) },
      });
    });
  });

  it("refuses a duplicate pending request for the same kind and target", async () => {
    await inRollback(async (tx) => {
      const [first] = [await newAdmin(tx)];
      const driver = await newUser(tx, "driver");
      const shipper = await newUser(tx, "shipper");
      await seedReserveFund(tx, 5_000, shipper.id);

      await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: driver.id,
        amountCents: 500,
        reason: "primeiro",
      });
      await expectDbError(
        tx,
        "money_requests_pending_target_unique",
        (sp) =>
          sp.insert(moneyRequests).values({
            kind: "reserve_payout",
            amountCents: 700,
            userId: driver.id,
            reason: "segundo",
            requestedBy: first.id,
          }),
        { code: "23505" },
      );
    });
  });
});

describe("reward hold decisions (AC-28.2, database)", () => {
  it("AC-28.2 release frees the reward at once, records the decision and enqueues reward_released", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      const loadId = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: driver.id,
        status: "closed",
      });
      await holdReward(tx, loadId, driver.id);
      expect(await driverAvailable(tx, driver.id)).toBe(0);

      const request = await createRequest(tx, first.id, {
        kind: "reward_hold_decision",
        loadId,
        decision: "release",
        reason: "localização real confirmada",
      });
      expect(request.amountCents).toBe(RULES.DRIVER_REWARD_CENTS);

      await execute(tx, request.id, second.id);

      const [decision] = await tx
        .select()
        .from(rewardHoldDecisions)
        .where(eq(rewardHoldDecisions.loadId, loadId));
      expect(decision).toMatchObject({
        loadId,
        moneyRequestId: request.id,
        decision: "release",
      });
      expect(await driverAvailable(tx, driver.id)).toBe(RULES.DRIVER_REWARD_CENTS);

      const [notice] = await tx
        .select()
        .from(notificationOutbox)
        .where(eq(notificationOutbox.dedupeKey, `reward_released:${loadId}`));
      expect(notice).toMatchObject({
        userId: driver.id,
        kind: "reward_released",
        loadId,
      });

      // A late signal never creates a new hold once the review has a decision.
      await holdReward(tx, loadId, driver.id, ":late");
      expect(
        await tx.select().from(rewardHolds).where(eq(rewardHolds.loadId, loadId)),
      ).toHaveLength(1);
      await expectDbError(tx, "reward_holds_guard", (sp) =>
        sp.insert(rewardHolds).values({ loadId, driverId: driver.id, reason: "pix_returned" }),
      );

      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "reward_hold_decision",
            loadId,
            decision: "forfeit",
            driverMessage: "tarde demais",
            reason: "já decidida",
            requestedBy: first.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });

  it("AC-28.2 forfeit debits the reward, keeps available non-negative, enqueues reward_forfeited and needs a message", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      const loadId = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: driver.id,
        status: "closed",
      });
      await holdReward(tx, loadId, driver.id);

      await expectDbError(tx, "money_requests_driver_message_matches_decision", (sp) =>
        sp.insert(moneyRequests).values({
          amountCents: 0,
          kind: "reward_hold_decision",
          loadId,
          decision: "forfeit",
          reason: "sem mensagem",
          requestedBy: first.id,
        }),
      );
      await expectDbError(tx, "money_requests_driver_message_matches_decision", (sp) =>
        sp.insert(moneyRequests).values({
          amountCents: 0,
          kind: "reward_hold_decision",
          loadId,
          decision: "release",
          driverMessage: "não deveria ter",
          reason: "mensagem indevida",
          requestedBy: first.id,
        }),
      );

      const request = await createRequest(tx, first.id, {
        kind: "reward_hold_decision",
        loadId,
        decision: "forfeit",
        driverMessage: "A localização não conferiu com a rota.",
        reason: "localização simulada",
      });
      expect(request.amountCents).toBe(RULES.DRIVER_REWARD_CENTS);
      await execute(tx, request.id, second.id);

      const entries = await tx
        .select()
        .from(driverWalletEntries)
        .where(eq(driverWalletEntries.loadId, loadId));
      expect(entries.map((entry) => [entry.kind, entry.amountCents]).sort()).toEqual([
        ["reward", RULES.DRIVER_REWARD_CENTS],
        ["reward_forfeit", -RULES.DRIVER_REWARD_CENTS],
      ]);
      expect(await driverAvailable(tx, driver.id)).toBe(0);
      expect(await driverAvailable(tx, driver.id)).toBeGreaterThanOrEqual(0);

      const [notice] = await tx
        .select()
        .from(notificationOutbox)
        .where(eq(notificationOutbox.dedupeKey, `reward_forfeited:${loadId}`));
      expect(notice).toMatchObject({
        userId: driver.id,
        kind: "reward_forfeited",
        loadId,
      });
    });
  });

  it("AC-28.2 refuses a reward decision with no hold, an expired review or a load that is not completed", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      const completedNoHold = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: driver.id,
        status: "closed",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "reward_hold_decision",
            loadId: completedNoHold,
            decision: "release",
            reason: "sem análise",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const expiredHold = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: driver.id,
        status: "closed",
      });
      await holdReward(tx, expiredHold, driver.id);
      await passTime(
        tx,
        sql`update reward_holds set created_at = now() - interval '8 days' where load_id = ${expiredHold}`,
      );
      await passTime(
        tx,
        sql`update driver_wallet_entries set available_at = now() - interval '1 day' where driver_id = ${driver.id}`,
      );
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "reward_hold_decision",
            loadId: expiredHold,
            decision: "release",
            reason: "análise vencida",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const paid = await insertLoad(tx, { shipperId: shipper.id, status: "paid" });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "reward_hold_decision",
            loadId: paid,
            decision: "release",
            reason: "não concluída",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });
});

describe("pix refunds (AC-28.3, database)", () => {
  async function pixRefundFixture(tx: Database) {
    const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
    const shipper = await newUser(tx, "shipper");
    const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "payment_expired" });
    const charge = await chargeOf(tx, loadId);
    const paymentId = await insertPayment(tx, charge.id, "duplicate", RULES.LOAD_PRICE_CENTS);
    const request = await createRequest(tx, first.id, {
      kind: "pix_refund",
      paymentEndToEndId: paymentId,
      reason: "Pix em duplicidade",
    });
    return { first, second, shipper, loadId, charge, paymentId, request };
  }

  async function insertSupportReversal(
    tx: Database,
    values: {
      chargeId: string;
      amountCents: number;
      paymentEndToEndId: string;
      moneyRequestId: string;
    },
  ) {
    await tx.insert(pixChargeReversals).values({
      chargeId: values.chargeId,
      endToEndId: randomEndToEndId(),
      amountCents: values.amountCents,
      reason: "refund",
      origin: "support",
      paymentEndToEndId: values.paymentEndToEndId,
      moneyRequestId: values.moneyRequestId,
    });
  }

  it("AC-28.3 executes a duplicate refund, requires its support reversal at commit and refuses a second refund", async () => {
    await inRollback(async (tx) => {
      const fixture = await pixRefundFixture(tx);
      expect(fixture.request.amountCents).toBe(RULES.LOAD_PRICE_CENTS);

      const executed = await execute(tx, fixture.request.id, fixture.second.id);
      expect(executed.status).toBe("executed");
      await insertSupportReversal(tx, {
        chargeId: fixture.charge.id,
        amountCents: executed.amountCents,
        paymentEndToEndId: fixture.paymentId,
        moneyRequestId: executed.id,
      });
      await tx.execute(sql`set constraints money_requests_reversal_consistent immediate`);

      const reversals = await tx
        .select()
        .from(pixChargeReversals)
        .where(eq(pixChargeReversals.moneyRequestId, executed.id));
      expect(reversals).toMatchObject([
        {
          chargeId: fixture.charge.id,
          amountCents: RULES.LOAD_PRICE_CENTS,
          reason: "refund",
          origin: "support",
          paymentEndToEndId: fixture.paymentId,
          moneyRequestId: executed.id,
        },
      ]);

      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "pix_refund",
            paymentEndToEndId: fixture.paymentId,
            reason: "segunda devolução",
            requestedBy: fixture.first.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });

  it("AC-28.3 fails the commit of an executed refund without its reversal", async () => {
    await expect(
      testApp.db.transaction(async (tx) => {
        const fixture = await pixRefundFixture(tx);
        await execute(tx, fixture.request.id, fixture.second.id);
        // No pix_charge_reversals row inserted: the deferred constraint trigger runs at COMMIT.
      }),
    ).rejects.toMatchObject({
      code: "23514",
      constraint_name: "money_requests_reversal_consistent",
    });
  });

  it("AC-28.3 refuses a support reversal whose amount does not match the request", async () => {
    await inRollback(async (tx) => {
      const fixture = await pixRefundFixture(tx);
      await execute(tx, fixture.request.id, fixture.second.id);
      await expectDbError(tx, "pix_charge_reversals_guard", (sp) =>
        insertSupportReversal(sp, {
          chargeId: fixture.charge.id,
          amountCents: fixture.request.amountCents - 1,
          paymentEndToEndId: fixture.paymentId,
          moneyRequestId: fixture.request.id,
        }),
      );
    });
  });

  it("AC-28.3 refuses invalid targets: applied payment, unknown payment and extra already resolved", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "paid" });
      const charge = await chargeOf(tx, loadId);
      const appliedId = await insertPayment(tx, charge.id, "applied", RULES.LOAD_PRICE_CENTS);

      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "pix_refund",
            paymentEndToEndId: appliedId,
            reason: "aplicado",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "pix_refund",
            paymentEndToEndId: randomEndToEndId(),
            reason: "inexistente",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      // A webhook refund already resolved part of the extra: the payment no longer fits.
      const otherShipper = await newUser(tx, "shipper");
      const otherLoad = await insertLoad(tx, {
        shipperId: otherShipper.id,
        status: "payment_expired",
      });
      const otherCharge = await chargeOf(tx, otherLoad);
      const duplicateId = await insertPayment(tx, otherCharge.id, "duplicate", 1_000);
      await tx.insert(pixChargeReversals).values({
        chargeId: otherCharge.id,
        endToEndId: randomEndToEndId(),
        amountCents: 600,
        reason: "refund",
        origin: "webhook",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "pix_refund",
            paymentEndToEndId: duplicateId,
            reason: "extra já resolvido",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });

  it("AC-28.3 keeps webhook reversals working and still creating reward holds on MED", async () => {
    await inRollback(async (tx) => {
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      const loadId = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: driver.id,
        status: "tracking",
      });
      const charge = await chargeOf(tx, loadId);
      await tx.insert(pixChargeReversals).values({
        chargeId: charge.id,
        endToEndId: randomEndToEndId(),
        amountCents: RULES.LOAD_PRICE_CENTS,
        reason: "med",
        origin: "webhook",
      });
      expect(
        await tx.select().from(rewardHolds).where(eq(rewardHolds.loadId, loadId)),
      ).toMatchObject([{ reason: "pix_returned", driverId: driver.id }]);

      await tx.insert(pixChargeReversals).values({
        chargeId: charge.id,
        endToEndId: randomEndToEndId(),
        amountCents: 500,
        reason: "refund",
        origin: "webhook",
      });
      await expectDbError(tx, "pix_charge_reversals_guard", (sp) =>
        sp.insert(pixChargeReversals).values({
          chargeId: charge.id,
          endToEndId: randomEndToEndId(),
          amountCents: 500,
          reason: "refund",
          origin: "support",
        }),
      );
    });
  });
});

describe("credit refunds (AC-28.4, database)", () => {
  async function creditRefundFixture(tx: Database) {
    const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
    const shipper = await newUser(tx, "shipper");
    const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
    const charge = await chargeOf(tx, loadId);
    const paymentId = await insertPayment(tx, charge.id, "applied", RULES.LOAD_PRICE_CENTS);
    await insertCreditEntry(tx, {
      shipperId: shipper.id,
      loadId,
      kind: "cancelled",
      amountCents: RULES.LOAD_PRICE_CENTS,
    });
    const request = await createRequest(tx, first.id, {
      kind: "credit_refund",
      loadId,
      reason: "devolver crédito em Pix",
    });
    return { first, second, shipper, loadId, charge, paymentId, request };
  }

  it("AC-28.4 refunds the credit with a negative refunded entry, zero balance and the applied payment reversal", async () => {
    await inRollback(async (tx) => {
      const fixture = await creditRefundFixture(tx);
      expect(fixture.request.amountCents).toBe(RULES.LOAD_PRICE_CENTS);
      const executed = await execute(tx, fixture.request.id, fixture.second.id);
      expect(executed.amountCents).toBe(RULES.LOAD_PRICE_CENTS);

      await tx.insert(pixChargeReversals).values({
        chargeId: fixture.charge.id,
        endToEndId: randomEndToEndId(),
        amountCents: executed.amountCents,
        reason: "refund",
        origin: "support",
        paymentEndToEndId: fixture.paymentId,
        moneyRequestId: executed.id,
      });
      await tx.execute(sql`set constraints money_requests_reversal_consistent immediate`);

      const entries = await tx
        .select()
        .from(shipperCreditEntries)
        .where(eq(shipperCreditEntries.loadId, fixture.loadId));
      expect(entries.map((entry) => [entry.kind, entry.amountCents])).toEqual([
        ["cancelled", RULES.LOAD_PRICE_CENTS],
        ["refunded", -RULES.LOAD_PRICE_CENTS],
      ]);
      expect(entries[1]).toMatchObject({ moneyRequestId: executed.id });
      const [balance] = await tx
        .select()
        .from(shipperCreditBalances)
        .where(eq(shipperCreditBalances.shipperId, fixture.shipper.id));
      expect(balance?.balanceCents).toBe(0);

      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "credit_refund",
            loadId: fixture.loadId,
            reason: "segunda devolução",
            requestedBy: fixture.first.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });

  it("AC-28.4 uses the least of the load credit and the current shipper balance", async () => {
    await inRollback(async (tx) => {
      const [first] = [await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      const charge = await chargeOf(tx, loadId);
      await insertPayment(tx, charge.id, "applied", RULES.LOAD_PRICE_CENTS);
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId,
        kind: "cancelled",
        amountCents: RULES.LOAD_PRICE_CENTS,
      });
      const [usedLoad] = await tx
        .insert(loads)
        .values({
          shipperId: shipper.id,
          createRequestId: randomUUID(),
          status: "awaiting_payment",
          creditAppliedCents: 800,
          priceCents: RULES.LOAD_PRICE_CENTS,
          driverRewardCents: RULES.DRIVER_REWARD_CENTS,
          platformShareCents: RULES.PLATFORM_SHARE_CENTS,
          pickupAddress: "Rua A, 1",
          pickupLat: -23.55,
          pickupLng: -46.63,
          dropoffAddress: "Rua B, 2",
          dropoffLat: -22.9,
          dropoffLng: -43.2,
        })
        .returning({ id: loads.id });
      if (!usedLoad) throw new Error("insert returned no row");
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId: usedLoad.id,
        kind: "applied_to_load",
        amountCents: -800,
      });
      const request = await createRequest(tx, first.id, {
        kind: "credit_refund",
        loadId,
        reason: "saldo menor que o crédito",
      });
      expect(request.amountCents).toBe(700);
    });
  });

  it("AC-28.4 refuses invalid targets: not cancelled/expired, no credit, no applied payment and no balance", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");

      const completed = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: (await newUser(tx, "driver")).id,
        status: "closed",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "credit_refund",
            loadId: completed,
            reason: "concluída",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const withoutCredit = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      const chargeWithoutCredit = await chargeOf(tx, withoutCredit);
      await insertPayment(tx, chargeWithoutCredit.id, "applied", RULES.LOAD_PRICE_CENTS);
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "credit_refund",
            loadId: withoutCredit,
            reason: "sem crédito",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const noApplied = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId: noApplied,
        kind: "cancelled",
        amountCents: RULES.LOAD_PRICE_CENTS,
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "credit_refund",
            loadId: noApplied,
            reason: "sem Pix aplicado",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const zeroBalance = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      const zeroCharge = await chargeOf(tx, zeroBalance);
      await insertPayment(tx, zeroCharge.id, "applied", RULES.LOAD_PRICE_CENTS);
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId: zeroBalance,
        kind: "cancelled",
        amountCents: RULES.LOAD_PRICE_CENTS,
      });
      const balanceRow = await tx
        .select()
        .from(shipperCreditBalances)
        .where(eq(shipperCreditBalances.shipperId, shipper.id));
      const current = balanceRow[0]?.balanceCents ?? 0;
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        kind: "account_deleted_forfeit",
        amountCents: -current,
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "credit_refund",
            loadId: zeroBalance,
            reason: "saldo zero",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });
});

describe("reserve payouts (AC-28.5, database)", () => {
  it("AC-28.5 pays a driver and a shipper from the fund, never below zero and never above the fund", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const driverA = await newUser(tx, "driver");
      const driverB = await newUser(tx, "driver");
      const shipper = await newUser(tx, "shipper");
      await seedReserveFund(tx, 5_000, shipper.id);

      const requestA = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: driverA.id,
        amountCents: 3_000,
        reason: "pagamento do fundo",
      });
      const requestB = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: driverB.id,
        amountCents: 3_000,
        reason: "segundo pedido",
      });
      await execute(tx, requestA.id, second.id);
      expect(await fundSum(tx)).toBe(2_000);

      const [payout] = await tx
        .select()
        .from(reserveFundEntries)
        .where(eq(reserveFundEntries.moneyRequestId, requestA.id));
      expect(payout).toMatchObject({
        kind: "payout",
        moneyRequestId: requestA.id,
        amountCents: -3_000,
        loadId: null,
      });
      const [credit] = await tx
        .select()
        .from(driverWalletEntries)
        .where(eq(driverWalletEntries.moneyRequestId, requestA.id));
      expect(credit).toMatchObject({
        driverId: driverA.id,
        kind: "reserve_credit",
        amountCents: 3_000,
        moneyRequestId: requestA.id,
        loadId: null,
      });
      expect(await driverAvailable(tx, driverA.id)).toBe(3_000);

      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) => execute(sp, requestB.id, second.id),
        {
          prefix: "money_request_invalid_target:",
        },
      );
      expect(
        await tx
          .select({ status: moneyRequests.status })
          .from(moneyRequests)
          .where(eq(moneyRequests.id, requestB.id)),
      ).toEqual([{ status: "pending" }]);

      // A new request above the remaining fund is already refused at request time.
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            kind: "reserve_payout",
            userId: driverB.id,
            amountCents: 3_000,
            reason: "acima do fundo",
            requestedBy: first.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const shipperRequest = await createRequest(tx, first.id, {
        kind: "reserve_payout",
        userId: shipper.id,
        amountCents: 1_000,
        reason: "crédito do fundo",
      });
      await execute(tx, shipperRequest.id, second.id);
      const [shipperCredit] = await tx
        .select()
        .from(shipperCreditEntries)
        .where(eq(shipperCreditEntries.moneyRequestId, shipperRequest.id));
      expect(shipperCredit).toMatchObject({
        shipperId: shipper.id,
        kind: "reserve_credit",
        amountCents: 1_000,
        loadId: null,
        moneyRequestId: shipperRequest.id,
      });
      const [balance] = await tx
        .select()
        .from(shipperCreditBalances)
        .where(eq(shipperCreditBalances.shipperId, shipper.id));
      expect(balance?.balanceCents).toBe(1_000);
      expect(await fundSum(tx)).toBe(1_000);
    });
  });

  it("AC-28.5 refuses payout targets outside R$ 0,01–R$ 100, missing users and direct ledger writes", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      await seedReserveFund(tx, 5_000, shipper.id);
      for (const amountCents of [0, RULES.RESERVE_PAYOUT_MAX_CENTS + 1]) {
        await expectDbError(
          tx,
          "money_request_invalid_target",
          (sp) =>
            sp.insert(moneyRequests).values({
              kind: "reserve_payout",
              userId: driver.id,
              amountCents,
              reason: "fora do limite",
              requestedBy: admin.id,
            }),
          { prefix: "money_request_invalid_target:" },
        );
      }
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            kind: "reserve_payout",
            userId: randomUUID(),
            amountCents: 100,
            reason: "usuário inexistente",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
      await expectDbError(tx, "driver_wallet_entries_guard", (sp) =>
        sp.insert(driverWalletEntries).values({
          driverId: driver.id,
          kind: "reserve_credit",
          amountCents: 100,
          moneyRequestId: randomUUID(),
        }),
      );
      await expectDbError(tx, "shipper_credit_entries_matches_load", (sp) =>
        sp.insert(shipperCreditEntries).values({
          shipperId: shipper.id,
          kind: "reserve_credit",
          amountCents: 100,
          moneyRequestId: randomUUID(),
        }),
      );
    });
  });
});

describe("outcome corrections (AC-28.6, database)", () => {
  it("AC-28.6 corrects an unproven load: +R$ 7 with the 7-day hold, reserve within the cap and the load unchanged", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      const loadId = await unprovenLoad(tx, shipper.id, driver.id);
      await seedReserveFund(tx, RULES.RESERVE_FUND_CAP_CENTS - 50, shipper.id);

      const request = await createRequest(tx, first.id, {
        kind: "outcome_correction",
        loadId,
        reason: "motorista provou a entrega por outro meio",
      });
      expect(request.amountCents).toBe(RULES.DRIVER_REWARD_CENTS);
      await execute(tx, request.id, second.id);

      const [load] = await tx.select().from(loads).where(eq(loads.id, loadId));
      expect(load).toMatchObject({ status: "closed", outcome: "unproven_delivery" });
      const [correction] = await tx
        .select()
        .from(loadOutcomeCorrections)
        .where(eq(loadOutcomeCorrections.loadId, loadId));
      expect(correction).toMatchObject({
        loadId,
        moneyRequestId: request.id,
      });
      const [reward] = await tx
        .select()
        .from(driverWalletEntries)
        .where(
          and(
            eq(driverWalletEntries.loadId, loadId),
            eq(driverWalletEntries.kind, "reward_correction"),
          ),
        );
      expect(reward).toMatchObject({
        driverId: driver.id,
        amountCents: RULES.DRIVER_REWARD_CENTS,
        loadId,
      });
      expect(reward?.availableAt.getTime()).toBeGreaterThan(Date.now() + 167 * 3_600_000);
      expect(await driverAvailable(tx, driver.id)).toBe(0);

      const [reserve] = await tx
        .select()
        .from(reserveFundEntries)
        .where(eq(reserveFundEntries.loadId, loadId));
      expect(reserve).toMatchObject({ kind: "load_completion", amountCents: 50 });
      expect(await fundSum(tx)).toBe(RULES.RESERVE_FUND_CAP_CENTS);

      // At the cap a second correction writes the reward but skips the reserve entry.
      const secondDriver = await newUser(tx, "driver");
      const secondLoad = await unprovenLoad(tx, shipper.id, secondDriver.id);
      const secondRequest = await createRequest(tx, first.id, {
        kind: "outcome_correction",
        loadId: secondLoad,
        reason: "outra correção",
      });
      await execute(tx, secondRequest.id, second.id);
      expect(
        await tx.select().from(reserveFundEntries).where(eq(reserveFundEntries.loadId, secondLoad)),
      ).toEqual([]);

      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "outcome_correction",
            loadId,
            reason: "repetida",
            requestedBy: first.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });

  it("AC-28.6 refuses corrections for completed loads, older than 90 days, open loads and malformed rows", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");

      const completed = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: driver.id,
        status: "closed",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "outcome_correction",
            loadId: completed,
            reason: "concluída",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const oldDriver = await newUser(tx, "driver");
      const tooOld = await unprovenLoad(
        tx,
        shipper.id,
        oldDriver.id,
        sql`now() - interval '91 days'`,
      );
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "outcome_correction",
            loadId: tooOld,
            reason: "mais de 90 dias",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const openDriver = await newUser(tx, "driver");
      const tracking = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: openDriver.id,
        status: "tracking",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "outcome_correction",
            loadId: tracking,
            reason: "ainda aberta",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const targetDriver = await newUser(tx, "driver");
      const target = await unprovenLoad(tx, shipper.id, targetDriver.id);
      await expectDbError(tx, "money_requests_target_matches_kind", (sp) =>
        sp.insert(moneyRequests).values({
          amountCents: 0,
          kind: "outcome_correction",
          loadId: target,
          userId: driver.id,
          reason: "alvo duplicado",
          requestedBy: admin.id,
        }),
      );
    });
  });
});

describe("money request security fixes (part 28 follow-up)", () => {
  it("credit_refund keeps the request amount fixed at execution and refuses a changed amount", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      const charge = await chargeOf(tx, loadId);
      await insertPayment(tx, charge.id, "applied", RULES.LOAD_PRICE_CENTS);
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId,
        kind: "cancelled",
        amountCents: RULES.LOAD_PRICE_CENTS,
      });
      await spendShipperCredit(tx, shipper.id, 500);
      expect(await shipperBalance(tx, shipper.id)).toBe(1_000);

      const request = await createRequest(tx, first.id, {
        kind: "credit_refund",
        loadId,
        reason: "montante fixo no pedido",
      });
      expect(request.amountCents).toBe(1_000);

      // A credit that arrived after the request raises the cap, but the stored amount stays 1000.
      const otherLoad = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId: otherLoad,
        kind: "cancelled",
        amountCents: RULES.LOAD_PRICE_CENTS,
      });
      expect(await shipperBalance(tx, shipper.id)).toBe(2_500);

      await expectDbError(
        tx,
        "money_request_immutable",
        (sp) => transition(sp, request.id, "executed", second.id, { amountCents: 1_500 }),
        { prefix: "money_request_immutable:" },
      );
      const executed = await execute(tx, request.id, second.id);
      expect(executed.amountCents).toBe(1_000);
      const [refunded] = await tx
        .select()
        .from(shipperCreditEntries)
        .where(
          and(eq(shipperCreditEntries.loadId, loadId), eq(shipperCreditEntries.kind, "refunded")),
        );
      expect(refunded?.amountCents).toBe(-1_000);
      expect(await shipperBalance(tx, shipper.id)).toBe(1_500);
    });
  });

  it("credit_refund refuses execution when the stored amount exceeds the current shipper balance", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      const charge = await chargeOf(tx, loadId);
      await insertPayment(tx, charge.id, "applied", RULES.LOAD_PRICE_CENTS);
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId,
        kind: "cancelled",
        amountCents: RULES.LOAD_PRICE_CENTS,
      });
      const request = await createRequest(tx, first.id, {
        kind: "credit_refund",
        loadId,
        reason: "saldo caiu depois",
      });
      expect(request.amountCents).toBe(RULES.LOAD_PRICE_CENTS);

      await spendShipperCredit(tx, shipper.id, 300);
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) => execute(sp, request.id, second.id),
        {
          prefix: "money_request_invalid_target:",
        },
      );
      const [pending] = await tx
        .select({ status: moneyRequests.status, amountCents: moneyRequests.amountCents })
        .from(moneyRequests)
        .where(eq(moneyRequests.id, request.id));
      expect(pending).toEqual({ status: "pending", amountCents: RULES.LOAD_PRICE_CENTS });
    });
  });

  it("credit_refund is capped by the applied Pix payment and its already reversed amount", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      const charge = await chargeOf(tx, loadId);
      await insertPayment(tx, charge.id, "applied", 700);
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId,
        kind: "cancelled",
        amountCents: RULES.LOAD_PRICE_CENTS,
      });
      const request = await createRequest(tx, first.id, {
        kind: "credit_refund",
        loadId,
        reason: "limitado ao Pix pago",
      });
      expect(request.amountCents).toBe(700);

      // Another reversal on the applied payment shrinks the stored refund cap at execution.
      await tx.insert(pixChargeReversals).values({
        chargeId: charge.id,
        endToEndId: randomEndToEndId(),
        amountCents: 200,
        reason: "refund",
        origin: "webhook",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) => execute(sp, request.id, second.id),
        {
          prefix: "money_request_invalid_target:",
        },
      );
    });
  });

  it("credit_refund support reversal cannot exceed the applied payment minus what was already reversed", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");
      const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "closed" });
      const charge = await chargeOf(tx, loadId);
      const appliedPaymentId = await insertPayment(tx, charge.id, "applied", 1_500);
      await insertCreditEntry(tx, {
        shipperId: shipper.id,
        loadId,
        kind: "cancelled",
        amountCents: 1_500,
      });
      const request = await createRequest(tx, first.id, {
        kind: "credit_refund",
        loadId,
        reason: "limite da reversão",
      });
      await execute(tx, request.id, second.id);
      await tx.insert(pixChargeReversals).values({
        chargeId: charge.id,
        endToEndId: randomEndToEndId(),
        amountCents: 1_000,
        reason: "refund",
        origin: "webhook",
      });
      await expectDbError(tx, "pix_charge_reversals_guard", (sp) =>
        sp.insert(pixChargeReversals).values({
          chargeId: charge.id,
          endToEndId: randomEndToEndId(),
          amountCents: 1_500,
          reason: "refund",
          origin: "support",
          paymentEndToEndId: appliedPaymentId,
          moneyRequestId: request.id,
        }),
      );
    });
  });

  it("outcome_correction is refused when the load Pix was returned by MED or refunds beyond the extra", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");

      const medDriver = await newUser(tx, "driver");
      const medLoad = await unprovenLoad(tx, shipper.id, medDriver.id);
      const medCharge = await chargeOf(tx, medLoad);
      await tx.insert(pixChargeReversals).values({
        chargeId: medCharge.id,
        endToEndId: randomEndToEndId(),
        amountCents: RULES.LOAD_PRICE_CENTS,
        reason: "med",
        origin: "webhook",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "outcome_correction",
            loadId: medLoad,
            reason: "Pix voltou por MED",
            requestedBy: first.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const refundDriver = await newUser(tx, "driver");
      const refundLoad = await unprovenLoad(tx, shipper.id, refundDriver.id);
      const refundCharge = await chargeOf(tx, refundLoad);
      await insertPayment(tx, refundCharge.id, "duplicate", 700);
      const request = await createRequest(tx, first.id, {
        kind: "outcome_correction",
        loadId: refundLoad,
        reason: "Pix devolvido depois do pedido",
      });
      await tx.insert(pixChargeReversals).values({
        chargeId: refundCharge.id,
        endToEndId: randomEndToEndId(),
        amountCents: 900,
        reason: "refund",
        origin: "webhook",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) => execute(sp, request.id, second.id),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });

  it("outcome_correction still allows refunds within the unapplied extra", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      const loadId = await unprovenLoad(tx, shipper.id, driver.id);
      const charge = await chargeOf(tx, loadId);
      await insertPayment(tx, charge.id, "duplicate", 1_000);
      await tx.insert(pixChargeReversals).values({
        chargeId: charge.id,
        endToEndId: randomEndToEndId(),
        amountCents: 1_000,
        reason: "refund",
        origin: "webhook",
      });
      const request = await createRequest(tx, admin.id, {
        kind: "outcome_correction",
        loadId,
        reason: "extra devolvido, carga não",
      });
      expect(request.amountCents).toBe(RULES.DRIVER_REWARD_CENTS);
    });
  });

  it("pix_refund is refused when a MED reversal makes the charge ambiguous (applied and unapplied payments)", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      const loadId = await insertLoad(tx, { shipperId: shipper.id, status: "paid" });
      const charge = await chargeOf(tx, loadId);
      await insertPayment(tx, charge.id, "applied", RULES.LOAD_PRICE_CENTS);
      const duplicateId = await insertPayment(tx, charge.id, "duplicate", RULES.LOAD_PRICE_CENTS);
      await tx.insert(pixChargeReversals).values({
        chargeId: charge.id,
        endToEndId: randomEndToEndId(),
        amountCents: 500,
        reason: "med",
        origin: "webhook",
      });
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "pix_refund",
            paymentEndToEndId: duplicateId,
            reason: "MED ambíguo",
            requestedBy: admin.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });

  it("reserve_payout takes the driver wallet lock and the reserve fund lock", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      const driver = await newUser(tx, "driver");
      await seedReserveFund(tx, 5_000, shipper.id);
      await createRequest(tx, admin.id, {
        kind: "reserve_payout",
        userId: driver.id,
        amountCents: 500,
        reason: "locks do saque",
      });
      const rows = await tx.execute<{ driverWallet: number; reserveFund: number }>(sql`
        select
          count(*) filter (
            where ((l.classid::text::bigint << 32) | l.objid::text::bigint)
              = hashtextextended('driver_wallet:' || ${driver.id}::text, 0)
          )::int as "driverWallet",
          count(*) filter (
            where ((l.classid::text::bigint << 32) | l.objid::text::bigint)
              = hashtextextended('reserve_fund', 0)
          )::int as "reserveFund"
        from pg_locks l
        where l.pid = pg_backend_pid()
          and l.locktype = 'advisory'
          and l.objsubid = 1
          and l.granted
      `);
      expect(rows[0]).toEqual({ driverWallet: 1, reserveFund: 1 });
    });
  });

  it("reserve_payout and outcome_correction refuse deleted, banned and banned-CPF targets", async () => {
    await inRollback(async (tx) => {
      const admin = await newAdmin(tx);
      const shipper = await newUser(tx, "shipper");
      await seedReserveFund(tx, 5_000, shipper.id);

      const bannedDriver = await newUser(tx, "driver");
      await banUser(tx, bannedDriver.id);
      const deletedDriver = await newUser(tx, "driver");
      await deleteUser(tx, deletedDriver.id);
      const bannedCpfDriver = await newUser(tx, "driver");
      await banCpfOf(tx, bannedCpfDriver.id);
      for (const userId of [bannedDriver.id, deletedDriver.id, bannedCpfDriver.id]) {
        await expectDbError(
          tx,
          "money_request_invalid_target",
          (sp) =>
            sp.insert(moneyRequests).values({
              kind: "reserve_payout",
              userId,
              amountCents: 500,
              reason: "usuário bloqueado",
              requestedBy: admin.id,
            }),
          { prefix: "money_request_invalid_target:" },
        );
      }

      const bannedCorrectionDriver = await newUser(tx, "driver");
      const bannedCorrectionLoad = await unprovenLoad(tx, shipper.id, bannedCorrectionDriver.id);
      await banUser(tx, bannedCorrectionDriver.id);
      const deletedCorrectionDriver = await newUser(tx, "driver");
      const deletedCorrectionLoad = await unprovenLoad(tx, shipper.id, deletedCorrectionDriver.id);
      await deleteUser(tx, deletedCorrectionDriver.id);
      const bannedCpfCorrectionDriver = await newUser(tx, "driver");
      const bannedCpfCorrectionLoad = await unprovenLoad(
        tx,
        shipper.id,
        bannedCpfCorrectionDriver.id,
      );
      await banCpfOf(tx, bannedCpfCorrectionDriver.id);
      for (const loadId of [bannedCorrectionLoad, deletedCorrectionLoad, bannedCpfCorrectionLoad]) {
        await expectDbError(
          tx,
          "money_request_invalid_target",
          (sp) =>
            sp.insert(moneyRequests).values({
              amountCents: 0,
              kind: "outcome_correction",
              loadId,
              reason: "motorista bloqueado",
              requestedBy: admin.id,
            }),
          { prefix: "money_request_invalid_target:" },
        );
      }
    });
  });

  it("reward_hold_decision refuses a review whose latest hold is older than 168 hours", async () => {
    await inRollback(async (tx) => {
      const [first, second] = [await newAdmin(tx), await newAdmin(tx)];
      const shipper = await newUser(tx, "shipper");

      const expiredDriver = await newUser(tx, "driver");
      const expiredLoad = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: expiredDriver.id,
        status: "closed",
      });
      await holdReward(tx, expiredLoad, expiredDriver.id);
      await passTime(
        tx,
        sql`update reward_holds set created_at = now() - interval '8 days' where load_id = ${expiredLoad}`,
      );
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) =>
          sp.insert(moneyRequests).values({
            amountCents: 0,
            kind: "reward_hold_decision",
            loadId: expiredLoad,
            decision: "release",
            reason: "análise vencida",
            requestedBy: first.id,
          }),
        { prefix: "money_request_invalid_target:" },
      );

      const freshHoldDriver = await newUser(tx, "driver");
      const freshHoldLoad = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: freshHoldDriver.id,
        status: "closed",
      });
      await holdReward(tx, freshHoldLoad, freshHoldDriver.id);
      await passTime(
        tx,
        sql`update reward_holds set created_at = now() - interval '8 days' where load_id = ${freshHoldLoad}`,
      );
      await tx
        .insert(rewardHolds)
        .values({ loadId: freshHoldLoad, driverId: freshHoldDriver.id, reason: "pix_returned" });
      const active = await createRequest(tx, first.id, {
        kind: "reward_hold_decision",
        loadId: freshHoldLoad,
        decision: "release",
        reason: "há análise nova",
      });
      expect(active.status).toBe("pending");

      const lateDriver = await newUser(tx, "driver");
      const lateLoad = await insertLoad(tx, {
        shipperId: shipper.id,
        driverId: lateDriver.id,
        status: "closed",
      });
      await holdReward(tx, lateLoad, lateDriver.id);
      const lateRequest = await createRequest(tx, first.id, {
        kind: "reward_hold_decision",
        loadId: lateLoad,
        decision: "release",
        reason: "venceu antes de executar",
      });
      await passTime(
        tx,
        sql`update reward_holds set created_at = now() - interval '8 days' where load_id = ${lateLoad}`,
      );
      await expectDbError(
        tx,
        "money_request_invalid_target",
        (sp) => execute(sp, lateRequest.id, second.id),
        { prefix: "money_request_invalid_target:" },
      );
    });
  });
});
