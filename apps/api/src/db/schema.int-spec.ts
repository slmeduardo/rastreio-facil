import { randomBytes, randomUUID } from "node:crypto";
import { CODE_ALPHABET, RULES, userRoleSchema } from "@rastreio/shared";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ACCOUNT_DELETION_INVENTORY } from "../auth/account-deletion.inventory.js";
import { EMAIL_TOKEN_TTL_MINUTES, THROTTLE_RULES } from "../auth/auth.constants.js";
import { PIX_PROVIDER_NAMES } from "../config/env.js";
import { findCreditBalanceMismatches } from "../payments/credit-reconciliation.js";
import {
  type CreditEntryValues,
  insertCreditEntry,
  insertLoad as insertPaidLoad,
  insertPixCharge,
  type PixChargeValues,
} from "../test/load-fixtures.js";
import type { Database } from "./database.service.js";
import * as schema from "./schema.js";
import { resolveTestDatabaseUrl } from "./test-database.js";

/**
 * Proves that the business invariants hold at the database level, on the disposable rastreio_test
 * database (recreated by the globalSetup). Every test runs inside a transaction that is rolled back.
 * Values are written by hand on purpose: the schema's value lists are not imported.
 */

const client = postgres(resolveTestDatabaseUrl(), { max: 1, onnotice: () => {} });
const db: Database = drizzle(client, { schema, casing: "snake_case" });

afterAll(() => client.end());

type Load = typeof schema.loads.$inferInsert;
type LoadStatus = typeof schema.loads.$inferSelect.status;
type LoadCode = typeof schema.loadCodes.$inferInsert;

const SHIPPER = "00000000-0000-4000-8000-000000000001";
const OTHER_SHIPPER = "00000000-0000-4000-8000-000000000002";
const DRIVER = "00000000-0000-4000-8000-000000000003";
const OTHER_DRIVER = "00000000-0000-4000-8000-000000000004";

const PAID_AT = new Date("2026-01-01T10:00:00Z");
const STARTED_AT = new Date("2026-01-01T12:00:00Z");
const CLOSED_AT = new Date("2026-01-02T12:00:00Z");
const USED_AT = new Date("2026-01-01T11:00:00Z");
const EXPIRES_AT = new Date("2026-01-31T10:00:00Z");
const CODE = "ABCDEFGHJKMN";

class Rollback extends Error {}

/** A promise with its `resolve` exposed. */
function deferred<T = void>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Runs `fn` in a transaction with the four fixed users, and always rolls it back. */
async function inRollback(fn: (tx: Database) => Promise<void>): Promise<void> {
  await db
    .transaction(async (tx) => {
      await tx.insert(schema.users).values([
        { id: SHIPPER, email: "shipper@example.com", passwordHash: "hash", role: "shipper" },
        {
          id: OTHER_SHIPPER,
          email: "other-shipper@example.com",
          passwordHash: "hash",
          role: "shipper",
        },
        { id: DRIVER, email: "driver@example.com", passwordHash: "hash", role: "driver" },
        {
          id: OTHER_DRIVER,
          email: "other-driver@example.com",
          passwordHash: "hash",
          role: "driver",
        },
      ]);
      await fn(tx);
      throw new Rollback();
    })
    .catch((error: unknown) => {
      if (!(error instanceof Rollback)) throw error;
    });
}

/** Runs `run` in a savepoint and asserts that it fails because of the named constraint or trigger. */
async function expectViolation(
  tx: Database,
  constraint: string,
  run: (sp: Database) => Promise<unknown>,
): Promise<void> {
  await expect(
    tx.transaction(async (sp) => {
      await run(sp);
    }),
  ).rejects.toMatchObject({ cause: { constraint_name: constraint } });
}

/** A valid load in `status`. `closed` stands for `completed` after tracking. */
function validLoad(status: LoadStatus): Load {
  const paid = status !== "awaiting_payment" && status !== "payment_expired";
  const withDriver = status === "linked" || status === "tracking" || status === "closed";
  const tracked = status === "tracking" || status === "closed";
  const closed = status === "closed";
  return {
    shipperId: SHIPPER,
    createRequestId: randomUUID(),
    status,
    priceCents: RULES.LOAD_PRICE_CENTS,
    driverRewardCents: RULES.DRIVER_REWARD_CENTS,
    platformShareCents: RULES.PLATFORM_SHARE_CENTS,
    pickupAddress: "Rua A, 1",
    pickupLat: -23.55,
    pickupLng: -46.63,
    dropoffAddress: "Rua B, 2",
    dropoffLat: -22.9,
    dropoffLng: -43.2,
    paidAt: paid ? PAID_AT : null,
    driverId: withDriver ? DRIVER : null,
    trackingStartedAt: tracked ? STARTED_AT : null,
    closedAt: closed ? CLOSED_AT : null,
    outcome: closed ? "completed" : null,
  };
}

async function insertLoad(tx: Database, load: Load): Promise<string> {
  const [row] = await tx.insert(schema.loads).values(load).returning({ id: schema.loads.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

function updateLoad(tx: Database, id: string, changes: Partial<Load>) {
  return tx.update(schema.loads).set(changes).where(eq(schema.loads.id, id));
}

function loadCode(loadId: string, changes: Partial<LoadCode> = {}): LoadCode {
  return { loadId, code: CODE, expiresAt: EXPIRES_AT, ...changes };
}

describe("test database", () => {
  it("runs on rastreio_test, never on the dev database", async () => {
    const rows = await db.execute<{ name: string }>(sql`select current_database() as name`);
    expect(rows[0]?.name).toBe("rastreio_test");
  });
});

describe("users", () => {
  it("rejects a repeated email", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "users_email_unique", (sp) =>
        sp.insert(schema.users).values({
          email: "shipper@example.com",
          passwordHash: "hash",
          role: "shipper",
        }),
      );
    });
  });

  it("rejects an email that is not lowercase", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "users_email_lowercase", (sp) =>
        sp
          .insert(schema.users)
          .values({ email: "NEW@example.com", passwordHash: "hash", role: "driver" }),
      );
    });
  });

  it("accepts exactly the roles of userRoleSchema", async () => {
    await inRollback(async (tx) => {
      const accepted: string[] = [];
      for (const role of [...userRoleSchema.options, "admin", "support"]) {
        const values = { email: `role-${role}@example.com`, passwordHash: "hash", role };
        if (userRoleSchema.safeParse(role).success) {
          await tx.insert(schema.users).values(values as typeof schema.users.$inferInsert);
          accepted.push(role);
        } else {
          await expectViolation(tx, "users_role_valid", (sp) =>
            sp.insert(schema.users).values(values as typeof schema.users.$inferInsert),
          );
        }
      }
      expect(accepted).toEqual(["shipper", "driver"]);
    });
  });

  it("rejects a role change (users_role_immutable)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "users_role_immutable", (sp) =>
        sp.update(schema.users).set({ role: "shipper" }).where(eq(schema.users.id, DRIVER)),
      );
    });
  });

  it("allows changing the email and the password hash (anonymization, plan 0008)", async () => {
    await inRollback(async (tx) => {
      await tx
        .update(schema.users)
        .set({ email: "deleted@invalid", passwordHash: "invalid" })
        .where(eq(schema.users.id, DRIVER));
    });
  });

  it("accepts a null password_changed_at", async () => {
    await inRollback(async (tx) => {
      const [row] = await tx
        .select({ value: schema.users.passwordChangedAt })
        .from(schema.users)
        .where(eq(schema.users.id, DRIVER));
      expect(row).toEqual({ value: null });
    });
  });

  it("rejects an unknown role", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "users_role_valid", (sp) =>
        sp
          .insert(schema.users)
          .values({ email: "new@example.com", passwordHash: "hash", role: "invalid" as never }),
      );
    });
  });

  it.each([
    ["0 characters", ""],
    ["61 characters", "x".repeat(61)],
  ])("rejects a name with %s", async (_label, name) => {
    await inRollback(async (tx) => {
      await expect(
        tx.transaction(async (sp) => {
          await sp.execute(sql`update users set name = ${name} where id = ${DRIVER}`);
        }),
      ).rejects.toMatchObject({ cause: { code: "23514" } });
    });
  });

  it.each([1, 60])("accepts a name of %i characters", async (length) => {
    await inRollback(async (tx) => {
      const name = "n".repeat(length);
      const rows = await tx.execute<{ name: string }>(
        sql`update users set name = ${name} where id = ${DRIVER} returning name`,
      );
      expect(rows[0]?.name).toBe(name);
    });
  });
});

type UserInsert = typeof schema.users.$inferInsert;
/** A partial row for `update(users).set(…)`, where any value may be SQL. */
type UserChanges = { [K in keyof UserInsert]?: UserInsert[K] | SQL };

/** The values `users_deleted_anonymized` requires, plus `deleted_at` (decision 2 of plan 0008). */
const ANONYMIZED = {
  email: sql`'deleted-' || ${schema.users.id}::text || '@invalid'`,
  passwordHash: "!",
  emailVerifiedAt: null,
  passwordChangedAt: null,
  deletedAt: sql`now()`,
};

/**
 * Per column marked "anonymized" in `ACCOUNT_DELETION_INVENTORY` (Postgres names): its value after
 * the deletion, and a value it may hold while the account is active. A new "anonymized" column needs
 * both here, and the check must refuse a deletion that forgets it.
 */
const ANONYMIZED_COLUMN_VALUES: Record<string, { deleted: SQL; active: SQL }> = {
  email: { deleted: sql`'deleted-' || id::text || '@invalid'`, active: sql`'driver@example.com'` },
  password_hash: { deleted: sql`'!'`, active: sql`'hash'` },
  email_verified_at: { deleted: sql`null`, active: sql`now()` },
  password_changed_at: { deleted: sql`null`, active: sql`now()` },
  name: { deleted: sql`null`, active: sql`'driver'` },
};

const INVENTORY_ANONYMIZED_COLUMNS = Object.entries(ACCOUNT_DELETION_INVENTORY.usersColumns)
  .filter(([, fate]) => fate === "anonymized")
  .map(([column]) => column);

function deleteAccount(tx: Database, id: string) {
  return tx.update(schema.users).set(ANONYMIZED).where(eq(schema.users.id, id));
}

describe("account deletion (plan 0008)", () => {
  it("accepts a fully anonymized deleted row", async () => {
    await inRollback(async (tx) => {
      await deleteAccount(tx, DRIVER);
      const [row] = await tx.select().from(schema.users).where(eq(schema.users.id, DRIVER));
      expect(row).toMatchObject({
        email: `deleted-${DRIVER}@invalid`,
        passwordHash: "!",
        emailVerifiedAt: null,
        passwordChangedAt: null,
        role: "driver",
      });
      expect(row?.deletedAt).toBeInstanceOf(Date);
    });
  });

  it("rejects deleted_at without anonymizing (users_deleted_anonymized)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "users_deleted_anonymized", (sp) =>
        sp.update(schema.users).set({ deletedAt: sql`now()` }).where(eq(schema.users.id, DRIVER)),
      );
    });
  });

  it.each(INVENTORY_ANONYMIZED_COLUMNS)(
    "rejects a deletion that forgets %s (users_deleted_anonymized)",
    async (column) => {
      const assignments = INVENTORY_ANONYMIZED_COLUMNS.map((name) => {
        const values = ANONYMIZED_COLUMN_VALUES[name];
        if (!values) throw new Error(`declare the values of ${name} in ANONYMIZED_COLUMN_VALUES`);
        return sql`${sql.identifier(name)} = ${name === column ? values.active : values.deleted}`;
      });
      await inRollback(async (tx) => {
        await expectViolation(tx, "users_deleted_anonymized", (sp) =>
          sp.execute(
            sql`update users set ${sql.join(assignments, sql`, `)}, deleted_at = now() where id = ${DRIVER}`,
          ),
        );
      });
    },
  );

  it.each<[string, UserChanges]>([
    ["deleted_at = NULL (reactivation)", { deletedAt: null }],
    ["a new email", { email: "back@example.com" }],
    ["a new password hash", { passwordHash: "hash" }],
    ["updated_at only", { updatedAt: sql`now()` }],
  ])("rejects any UPDATE of a deleted row: %s (users_deleted_final)", async (_label, changes) => {
    await inRollback(async (tx) => {
      await deleteAccount(tx, DRIVER);
      await expectViolation(tx, "users_deleted_final", (sp) =>
        sp.update(schema.users).set(changes).where(eq(schema.users.id, DRIVER)),
      );
    });
  });

  it("still allows a DELETE of a deleted row nothing points to (purge of plan 0031)", async () => {
    await inRollback(async (tx) => {
      await deleteAccount(tx, DRIVER);
      const deleted = await tx
        .delete(schema.users)
        .where(eq(schema.users.id, DRIVER))
        .returning({ id: schema.users.id });
      expect(deleted).toEqual([{ id: DRIVER }]);
    });
  });

  it("rejects a session for a deleted account (sessions_user_active)", async () => {
    await inRollback(async (tx) => {
      await deleteAccount(tx, DRIVER);
      await expectViolation(tx, "sessions_user_active", (sp) =>
        sp.insert(schema.sessions).values({
          userId: DRIVER,
          tokenHash: "a".repeat(64),
          expiresAt: sql`now() + interval '30 days'`,
        }),
      );
    });
  });

  it("rejects an email token for a deleted account (email_tokens_user_active)", async () => {
    await inRollback(async (tx) => {
      await deleteAccount(tx, DRIVER);
      await expectViolation(tx, "email_tokens_user_active", (sp) =>
        sp.insert(schema.emailTokens).values({
          userId: DRIVER,
          purpose: "password_reset",
          tokenHash: "a".repeat(64),
          expiresAt: sql`now() + interval '1 hour'`,
        }),
      );
    });
  });

  it.each(["sessions", "email_tokens"] as const)(
    "leaves an unknown user id in %s to the FK (23503)",
    async (table) => {
      const unknown = "00000000-0000-4000-8000-0000000000ff";
      await inRollback(async (tx) => {
        const insert =
          table === "sessions"
            ? (sp: Database) =>
                sp.insert(schema.sessions).values({
                  userId: unknown,
                  tokenHash: "a".repeat(64),
                  expiresAt: sql`now() + interval '30 days'`,
                })
            : (sp: Database) =>
                sp.insert(schema.emailTokens).values({
                  userId: unknown,
                  purpose: "password_reset",
                  tokenHash: "a".repeat(64),
                  expiresAt: sql`now() + interval '1 hour'`,
                });
        await expect(
          tx.transaction(async (sp) => {
            await insert(sp);
          }),
        ).rejects.toMatchObject({ cause: { code: "23503" } });
      });
    },
  );

  it("a session INSERT that waits for a deletion in progress is rejected after its commit", async () => {
    // Two real connections: the deletion holds FOR UPDATE, the INSERT waits on the FOR SHARE of
    // assert_user_active and then re-reads the committed row. Committed rows are synthetic and
    // unique to this test.
    const race = postgres(resolveTestDatabaseUrl(), { max: 2, onnotice: () => {} });
    const raceDb: Database = drizzle(race, { schema, casing: "snake_case" });
    try {
      const [user] = await raceDb
        .insert(schema.users)
        .values({ email: `race-${randomUUID()}@example.com`, passwordHash: "hash", role: "driver" })
        .returning({ id: schema.users.id });
      if (!user) throw new Error("insert returned no row");
      const locked = deferred();
      const finish = deferred();
      const deletion = raceDb.transaction(async (tx) => {
        await tx.execute(sql`select id from users where id = ${user.id} for update`);
        await deleteAccount(tx, user.id);
        locked.resolve();
        await finish.promise;
      });
      await locked.promise;

      const pid = deferred<number>();
      const insert = raceDb.transaction(async (tx) => {
        const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
        pid.resolve(Number(row?.pid));
        await tx.insert(schema.sessions).values({
          userId: user.id,
          tokenHash: randomBytes(32).toString("hex"),
          expiresAt: sql`now() + interval '30 days'`,
        });
      });
      // Settled into a value at once: the rejection arrives while the deletion commits.
      const insertOutcome = insert.then(
        () => undefined,
        (error: unknown) => error,
      );
      const insertPid = await pid.promise;
      // Deterministic: the INSERT is really waiting on the row lock before the deletion commits.
      await vi.waitFor(
        async () => {
          const [row] = await db.execute<{ waiting: string | null }>(
            sql`select wait_event_type as waiting from pg_stat_activity where pid = ${insertPid}`,
          );
          expect(row?.waiting).toBe("Lock");
        },
        { timeout: 5000, interval: 20 },
      );
      finish.resolve();
      await deletion;

      expect(await insertOutcome).toMatchObject({
        cause: { constraint_name: "sessions_user_active" },
      });
      const rows = await raceDb
        .select()
        .from(schema.sessions)
        .where(eq(schema.sessions.userId, user.id));
      expect(rows).toEqual([]);
    } finally {
      await race.end();
    }
  });
});

describe("load states", () => {
  const validStates: [string, Load][] = [
    ["awaiting_payment", validLoad("awaiting_payment")],
    ["payment_expired", validLoad("payment_expired")],
    ["paid", validLoad("paid")],
    ["linked", validLoad("linked")],
    ["tracking", validLoad("tracking")],
    ["closed as completed", validLoad("closed")],
    ["closed as low_coverage", { ...validLoad("closed"), outcome: "low_coverage" }],
    ["closed as unproven_delivery", { ...validLoad("closed"), outcome: "unproven_delivery" }],
    [
      "closed as cancelled, with a driver",
      { ...validLoad("closed"), outcome: "cancelled", trackingStartedAt: null },
    ],
    [
      "closed as cancelled, without a driver",
      { ...validLoad("closed"), outcome: "cancelled", trackingStartedAt: null, driverId: null },
    ],
    [
      "closed as code_expired, with a driver",
      { ...validLoad("closed"), outcome: "code_expired", trackingStartedAt: null },
    ],
    [
      "closed as code_expired, without a driver",
      { ...validLoad("closed"), outcome: "code_expired", trackingStartedAt: null, driverId: null },
    ],
  ];

  it.each(validStates)("accepts %s", async (_label, load) => {
    await inRollback(async (tx) => {
      await insertLoad(tx, load);
    });
  });

  const invalidStates: [string, string, Load][] = [
    ["loads_paid_at_matches_status", "paid without paidAt", { ...validLoad("paid"), paidAt: null }],
    [
      "loads_paid_at_matches_status",
      "awaiting_payment with paidAt",
      { ...validLoad("awaiting_payment"), paidAt: PAID_AT },
    ],
    [
      "loads_closed_iff_closed_at",
      "closed without closedAt",
      { ...validLoad("closed"), closedAt: null },
    ],
    [
      "loads_closed_iff_closed_at",
      "paid with closedAt",
      { ...validLoad("paid"), closedAt: CLOSED_AT },
    ],
    [
      "loads_outcome_iff_closed",
      "closed without outcome",
      { ...validLoad("closed"), outcome: null },
    ],
    [
      "loads_outcome_iff_closed",
      "paid with cancelled",
      { ...validLoad("paid"), outcome: "cancelled" },
    ],
    [
      "loads_driver_matches_status",
      "linked without driver",
      { ...validLoad("linked"), driverId: null },
    ],
    ["loads_driver_matches_status", "paid with driver", { ...validLoad("paid"), driverId: DRIVER }],
    [
      "loads_tracking_start_matches_status",
      "linked with tracking start",
      { ...validLoad("linked"), trackingStartedAt: STARTED_AT },
    ],
    [
      "loads_tracking_start_matches_status",
      "tracking without tracking start",
      { ...validLoad("tracking"), trackingStartedAt: null },
    ],
    [
      "loads_outcome_matches_tracking",
      "completed without tracking start",
      { ...validLoad("closed"), trackingStartedAt: null },
    ],
    [
      "loads_outcome_matches_tracking",
      "cancelled with tracking start and driver",
      { ...validLoad("closed"), outcome: "cancelled" },
    ],
    [
      "loads_tracked_has_driver",
      "completed with tracking start and no driver",
      { ...validLoad("closed"), driverId: null },
    ],
    [
      "loads_status_valid",
      "an unknown status",
      { ...validLoad("paid"), status: "invalid" as never },
    ],
    [
      "loads_outcome_valid",
      "an unknown outcome",
      { ...validLoad("closed"), outcome: "invalid" as never },
    ],
  ];

  it.each(invalidStates)("rejects with %s: %s", async (constraint, _label, load) => {
    await inRollback(async (tx) => {
      await expectViolation(tx, constraint, (sp) => insertLoad(sp, load));
    });
  });
});

describe("load amounts and limits", () => {
  it("rejects a split that does not add up to the price", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "loads_split_matches_price", (sp) =>
        insertLoad(sp, { ...validLoad("paid"), driverRewardCents: 800 }),
      );
    });
  });

  it.each([
    [0, 0, 0],
    [1500, -100, 1600],
    [1500, 1600, -100],
  ])("rejects price/reward/share %i/%i/%i", async (price, reward, share) => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "loads_amounts_non_negative", (sp) =>
        insertLoad(sp, {
          ...validLoad("paid"),
          priceCents: price,
          driverRewardCents: reward,
          platformShareCents: share,
        }),
      );
    });
  });

  it.each([
    [1500, 0, 1500],
    [1500, 1500, 0],
  ])("accepts price/reward/share %i/%i/%i", async (price, reward, share) => {
    await inRollback(async (tx) => {
      await insertLoad(tx, {
        ...validLoad("paid"),
        priceCents: price,
        driverRewardCents: reward,
        platformShareCents: share,
      });
    });
  });

  it("accepts 2 address edits and 1 driver swap", async () => {
    await inRollback(async (tx) => {
      await insertLoad(tx, { ...validLoad("paid"), addressEdits: 2, driverSwaps: 1 });
    });
  });

  it("rejects a 3rd address edit", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "loads_address_edits_limit", (sp) =>
        insertLoad(sp, { ...validLoad("paid"), addressEdits: 3 }),
      );
    });
  });

  it("rejects a 2nd driver swap", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "loads_driver_swaps_limit", (sp) =>
        insertLoad(sp, { ...validLoad("paid"), driverSwaps: 2 }),
      );
    });
  });

  it.each<[string, Partial<Load>]>([
    [
      "at -90/-180 and 90/180",
      { pickupLat: -90, pickupLng: -180, dropoffLat: 90, dropoffLng: 180 },
    ],
    [
      "at 90/180 and -90/-180",
      { pickupLat: 90, pickupLng: 180, dropoffLat: -90, dropoffLng: -180 },
    ],
  ])("accepts coordinates %s", async (_label, changes) => {
    await inRollback(async (tx) => {
      await insertLoad(tx, { ...validLoad("paid"), ...changes });
    });
  });

  it.each<[string, Partial<Load>]>([
    ["pickupLat -91", { pickupLat: -91 }],
    ["pickupLng 181", { pickupLng: 181 }],
    ["dropoffLat 91", { dropoffLat: 91 }],
    ["dropoffLng -181", { dropoffLng: -181 }],
  ])("rejects %s", async (_label, changes) => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "loads_coordinates_valid", (sp) =>
        insertLoad(sp, { ...validLoad("paid"), ...changes }),
      );
    });
  });

  it("allows only one active load per driver", async () => {
    await inRollback(async (tx) => {
      await insertLoad(tx, validLoad("closed"));
      await insertLoad(tx, validLoad("linked"));
      await expectViolation(tx, "loads_one_active_per_driver", (sp) =>
        insertLoad(sp, validLoad("tracking")),
      );
    });
  });

  it("accepts null or a load name of up to 60 characters, and rejects empty or 61", async () => {
    await inRollback(async (tx) => {
      await insertLoad(tx, { ...validLoad("paid"), name: null });
      await insertLoad(tx, {
        ...validLoad("paid"),
        name: "x".repeat(RULES.LOAD_NAME_MAX_LENGTH),
      });
      for (const name of ["", "x".repeat(RULES.LOAD_NAME_MAX_LENGTH + 1)]) {
        await expectViolation(tx, "loads_name_valid", (sp) =>
          insertLoad(sp, { ...validLoad("paid"), name }),
        );
      }
    });
  });
});

describe("load update guards", () => {
  const cases: [string, string, Load, Partial<Load>][] = [
    ["loads_terms_immutable", "paid: shipper", validLoad("paid"), { shipperId: OTHER_SHIPPER }],
    ["loads_terms_immutable", "paid: price", validLoad("paid"), { priceCents: 1600 }],
    ["loads_terms_immutable", "paid: reward", validLoad("paid"), { driverRewardCents: 800 }],
    [
      "loads_terms_immutable",
      "paid: platform share",
      validLoad("paid"),
      { platformShareCents: 900 },
    ],
    [
      "loads_counters_never_decrease",
      "paid: address edits 1 → 0",
      { ...validLoad("paid"), addressEdits: 1 },
      { addressEdits: 0 },
    ],
    [
      "loads_counters_never_decrease",
      "paid: driver swaps 1 → 0",
      { ...validLoad("paid"), driverSwaps: 1 },
      { driverSwaps: 0 },
    ],
    [
      "loads_tracking_start_immutable",
      "tracking: another start time",
      validLoad("tracking"),
      { trackingStartedAt: CLOSED_AT },
    ],
    [
      "loads_tracking_start_immutable",
      "tracking: another driver",
      validLoad("tracking"),
      { driverId: OTHER_DRIVER },
    ],
    [
      "loads_tracking_start_immutable",
      // Not completed: a completed close without closed_by is refused first by loads_close_on_arrival.
      "tracking: unproven with another driver",
      validLoad("tracking"),
      {
        status: "closed",
        outcome: "unproven_delivery",
        closedAt: CLOSED_AT,
        driverId: OTHER_DRIVER,
      },
    ],
    [
      "loads_tracking_start_immutable",
      "tracking: cancelled without tracking start",
      validLoad("tracking"),
      { status: "closed", outcome: "cancelled", closedAt: CLOSED_AT, trackingStartedAt: null },
    ],
    [
      "loads_final_state_immutable",
      "completed: back to tracking",
      validLoad("closed"),
      { status: "tracking", outcome: null, closedAt: null },
    ],
    [
      "loads_final_state_immutable",
      "completed: another outcome",
      validLoad("closed"),
      { outcome: "low_coverage" },
    ],
    [
      "loads_final_state_immutable",
      "completed: another closedAt",
      validLoad("closed"),
      { closedAt: new Date("2026-01-03T12:00:00Z") },
    ],
    [
      "loads_final_state_immutable",
      "cancelled without tracking start or driver: a driver",
      { ...validLoad("closed"), outcome: "cancelled", trackingStartedAt: null, driverId: null },
      { driverId: DRIVER },
    ],
    [
      "loads_final_state_immutable",
      "payment_expired: back to awaiting_payment",
      validLoad("payment_expired"),
      { status: "awaiting_payment" },
    ],
  ];

  it.each(cases)("rejects with %s: %s", async (constraint, _label, initial, changes) => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, initial);
      await expectViolation(tx, constraint, (sp) => updateLoad(sp, id, changes));
    });
  });
});

describe("load transitions", () => {
  it.each<[string, Load, Partial<Load>]>([
    [
      "awaiting_payment → payment_expired",
      validLoad("awaiting_payment"),
      { status: "payment_expired" },
    ],
    [
      "linked → cancelled, keeping the driver",
      validLoad("linked"),
      { status: "closed", outcome: "cancelled", closedAt: CLOSED_AT },
    ],
    [
      "paid → code_expired",
      validLoad("paid"),
      { status: "closed", outcome: "code_expired", closedAt: CLOSED_AT },
    ],
  ])("accepts %s", async (_label, initial, changes) => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, initial);
      await updateLoad(tx, id, changes);
    });
  });

  it("accepts the full flow with one driver swap", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("awaiting_payment"));
      await updateLoad(tx, loadId, { status: "paid", paidAt: PAID_AT });
      const [first] = await tx
        .insert(schema.loadCodes)
        .values(loadCode(loadId))
        .returning({ id: schema.loadCodes.id });
      if (!first) throw new Error("insert returned no row");

      // DRIVER links with code 1.
      await updateLoad(tx, loadId, { status: "linked", driverId: DRIVER });
      await tx
        .update(schema.loadCodes)
        .set({ status: "used", usedAt: USED_AT, usedBy: DRIVER })
        .where(eq(schema.loadCodes.id, first.id));

      // DRIVER leaves: the swap revokes code 1 (keeping its use) and only then issues code 2.
      await updateLoad(tx, loadId, { status: "paid", driverId: null, driverSwaps: 1 });
      await tx
        .update(schema.loadCodes)
        .set({ status: "revoked" })
        .where(eq(schema.loadCodes.id, first.id));
      const [second] = await tx
        .insert(schema.loadCodes)
        .values(loadCode(loadId, { code: "PQRSTUVWXYZ2" }))
        .returning({ id: schema.loadCodes.id });
      if (!second) throw new Error("insert returned no row");

      // OTHER_DRIVER links with code 2, tracks and completes.
      await updateLoad(tx, loadId, { status: "linked", driverId: OTHER_DRIVER });
      await tx
        .update(schema.loadCodes)
        .set({ status: "used", usedAt: STARTED_AT, usedBy: OTHER_DRIVER })
        .where(eq(schema.loadCodes.id, second.id));
      await updateLoad(tx, loadId, { status: "tracking", trackingStartedAt: STARTED_AT });
      await updateLoad(tx, loadId, {
        status: "closed",
        outcome: "unproven_delivery",
        closedAt: CLOSED_AT,
      });

      const [load] = await tx.select().from(schema.loads).where(eq(schema.loads.id, loadId));
      expect(load).toMatchObject({
        outcome: "unproven_delivery",
        driverId: OTHER_DRIVER,
        driverSwaps: 1,
      });
      const [code] = await tx
        .select()
        .from(schema.loadCodes)
        .where(eq(schema.loadCodes.id, first.id));
      expect(code).toMatchObject({ status: "revoked", usedAt: USED_AT, usedBy: DRIVER });
      const [secondCode] = await tx
        .select()
        .from(schema.loadCodes)
        .where(eq(schema.loadCodes.id, second.id));
      expect(secondCode).toMatchObject({ status: "used", usedBy: OTHER_DRIVER });
    });
  });

  it("accepts an interrupted load before the 192 h window (loads_unproven_after_window)", async () => {
    await inRollback(async (tx) => {
      const now = new Date();
      const id = await insertLoad(tx, { ...validLoad("tracking"), trackingStartedAt: now });
      // Without the interrupt, unproven_delivery inside the window is still refused.
      await expectViolation(tx, "loads_unproven_after_window", (sp) =>
        updateLoad(sp, id, { status: "closed", outcome: "unproven_delivery", closedAt: now }),
      );
      await updateLoad(tx, id, {
        status: "closed",
        outcome: "unproven_delivery",
        closedAt: now,
        interruptedAt: now,
      });
    });
  });

  it("rejects interrupted_at with another outcome (loads_interrupted_is_unproven)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "loads_interrupted_is_unproven", (sp) =>
        insertLoad(sp, { ...validLoad("closed"), interruptedAt: CLOSED_AT }),
      );
    });
  });

  it("rejects interrupted_at different from closed_at (loads_interrupted_is_unproven)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "loads_interrupted_is_unproven", (sp) =>
        insertLoad(sp, {
          ...validLoad("closed"),
          outcome: "unproven_delivery",
          interruptedAt: new Date("2026-01-03T12:00:00Z"),
        }),
      );
    });
  });

  it("rejects interrupted_at on a load already closed by the deadline (loads_interrupted_immutable)", async () => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, {
        ...validLoad("closed"),
        outcome: "unproven_delivery",
      });
      await expectViolation(tx, "loads_interrupted_immutable", (sp) =>
        updateLoad(sp, id, { interruptedAt: CLOSED_AT }),
      );
    });
  });

  it("allows anonymizing addresses and coordinates after closing", async () => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, validLoad("closed"));
      await updateLoad(tx, id, {
        pickupAddress: "anonymized",
        dropoffAddress: "anonymized",
        pickupLat: 0,
        pickupLng: 0,
        dropoffLat: 0,
        dropoffLng: 0,
      });
    });
  });

  it("AC-14.3 rejects closing a tracking load as low_coverage", async () => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, validLoad("tracking"));
      await expectViolation(tx, "loads_close_on_arrival", (sp) =>
        updateLoad(sp, id, {
          status: "closed",
          outcome: "low_coverage",
          closedBy: "shipper",
          coveragePercent: 10,
          closedAt: CLOSED_AT,
        }),
      );
    });
  });

  it("AC-14.3 rejects a shipper close as unproven_delivery", async () => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, validLoad("tracking"));
      await expectViolation(tx, "loads_close_on_arrival", (sp) =>
        updateLoad(sp, id, {
          status: "closed",
          outcome: "unproven_delivery",
          closedBy: "shipper",
          coveragePercent: 10,
          closedAt: CLOSED_AT,
        }),
      );
    });
  });

  it("AC-14.3 rejects setting shipper_closed_at", async () => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, {
        ...validLoad("tracking"),
        trackingStartedAt: new Date(),
      });
      await expectViolation(tx, "loads_pending_close", (sp) =>
        updateLoad(sp, id, { shipperClosedAt: new Date() }),
      );
    });
  });

  it("AC-14.3 rejects a shipper close after the tracking limit by the database clock", async () => {
    await inRollback(async (tx) => {
      const startedAt = new Date(Date.now() - 100 * 3_600_000);
      const closedAt = new Date(startedAt.getTime() + 95 * 3_600_000);
      const id = await insertLoad(tx, { ...validLoad("tracking"), trackingStartedAt: startedAt });
      await expectViolation(tx, "loads_close_on_arrival", (sp) =>
        updateLoad(sp, id, {
          status: "closed",
          outcome: "completed",
          closedBy: "shipper",
          coveragePercent: 100,
          closedAt,
        }),
      );
    });
  });

  it("AC-14.3 rejects a shipper close before tracking started", async () => {
    await inRollback(async (tx) => {
      const startedAt = new Date(Date.now() - 2 * 3_600_000);
      const closedAt = new Date(startedAt.getTime() - 60_000);
      const id = await insertLoad(tx, { ...validLoad("tracking"), trackingStartedAt: startedAt });
      await expectViolation(tx, "loads_close_on_arrival", (sp) =>
        updateLoad(sp, id, {
          status: "closed",
          outcome: "completed",
          closedBy: "shipper",
          coveragePercent: 100,
          closedAt,
        }),
      );
    });
  });

  it("AC-14.3 rejects a legacy close as unproven_delivery", async () => {
    await inRollback(async (tx) => {
      const startedAt = new Date(Date.now() - 200 * 3_600_000);
      const shipperClosedAt = new Date(startedAt.getTime() + 3_600_000);
      const id = await insertLoad(tx, {
        ...validLoad("tracking"),
        trackingStartedAt: startedAt,
        shipperClosedAt,
      });
      await expectViolation(tx, "loads_close_on_arrival", (sp) =>
        updateLoad(sp, id, {
          status: "closed",
          outcome: "unproven_delivery",
          closedAt: shipperClosedAt,
        }),
      );
    });
  });

  it("AC-14.3 rejects a legacy close without closed_by", async () => {
    await inRollback(async (tx) => {
      const startedAt = new Date(Date.now() - 100 * 3_600_000);
      const shipperClosedAt = new Date(startedAt.getTime() + 3_600_000);
      const id = await insertLoad(tx, {
        ...validLoad("tracking"),
        trackingStartedAt: startedAt,
        shipperClosedAt,
      });
      await expectViolation(tx, "loads_close_on_arrival", (sp) =>
        updateLoad(sp, id, {
          status: "closed",
          outcome: "completed",
          closedAt: shipperClosedAt,
        }),
      );
    });
  });

  it("AC-14.3 rejects closing a linked load as completed", async () => {
    await inRollback(async (tx) => {
      const id = await insertLoad(tx, validLoad("linked"));
      await expectViolation(tx, "loads_close_on_arrival", (sp) =>
        updateLoad(sp, id, {
          status: "closed",
          outcome: "completed",
          closedBy: "receipt",
          coveragePercent: 100,
          closedAt: CLOSED_AT,
        }),
      );
    });
  });

  it("AC-14.3 closes a legacy load at its shipper_closed_at after the tracking limit", async () => {
    await inRollback(async (tx) => {
      const startedAt = new Date(Date.now() - 100 * 3_600_000);
      const shipperClosedAt = new Date(startedAt.getTime() + 3_600_000);
      const id = await insertLoad(tx, {
        ...validLoad("tracking"),
        trackingStartedAt: startedAt,
        shipperClosedAt,
      });
      await updateLoad(tx, id, {
        status: "closed",
        outcome: "completed",
        closedBy: "shipper",
        coveragePercent: 100,
        closedAt: shipperClosedAt,
      });
      const [load] = await tx.select().from(schema.loads).where(eq(schema.loads.id, id));
      expect(load).toMatchObject({
        status: "closed",
        outcome: "completed",
        closedBy: "shipper",
        closedAt: shipperClosedAt,
      });
    });
  });
});

describe("load codes", () => {
  it.each<[string, Partial<LoadCode>]>([
    ["active without use", { status: "active" }],
    ["used with use", { status: "used", usedAt: USED_AT, usedBy: DRIVER }],
    ["revoked without use", { status: "revoked" }],
    ["revoked with use", { status: "revoked", usedAt: USED_AT, usedBy: DRIVER }],
    ["revoked by the shipper", { status: "revoked", revokedAt: USED_AT, revokedBy: "shipper" }],
    ["revoked by the driver", { status: "revoked", revokedAt: USED_AT, revokedBy: "driver" }],
    ["revoked by the idle job", { status: "revoked", revokedAt: USED_AT, revokedBy: "idle" }],
    ["expired without use", { status: "expired" }],
    ["expired with use", { status: "expired", usedAt: USED_AT, usedBy: DRIVER }],
  ])("accepts %s", async (_label, changes) => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      await tx.insert(schema.loadCodes).values(loadCode(loadId, changes));
    });
  });

  it.each<[string, string, Partial<LoadCode>]>([
    [
      "load_codes_use_matches_status",
      "active with use",
      { status: "active", usedAt: USED_AT, usedBy: DRIVER },
    ],
    ["load_codes_use_matches_status", "used without use", { status: "used" }],
    ["load_codes_use_complete", "revoked with usedAt only", { status: "revoked", usedAt: USED_AT }],
    ["load_codes_use_complete", "revoked with usedBy only", { status: "revoked", usedBy: DRIVER }],
    ["load_codes_status_valid", "an unknown status", { status: "invalid" as never }],
    [
      "load_codes_revoked_by_valid",
      "an unknown revoker",
      { status: "revoked", revokedAt: USED_AT, revokedBy: "invalid" as never },
    ],
    [
      "load_codes_revoked_fields_together",
      "revokedAt without revokedBy",
      { status: "revoked", revokedAt: USED_AT },
    ],
    [
      "load_codes_revoked_fields_together",
      "revokedBy without revokedAt",
      { status: "revoked", revokedBy: "shipper" },
    ],
    [
      "load_codes_revoked_matches_status",
      "revokedAt on an active code",
      { status: "active", revokedAt: USED_AT, revokedBy: "shipper" },
    ],
  ])("rejects with %s: %s", async (constraint, _label, changes) => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      await expectViolation(tx, constraint, (sp) =>
        sp.insert(schema.loadCodes).values(loadCode(loadId, changes)),
      );
    });
  });

  it.each(["ABCDEFGHJKM", "ABCDEFGHJKMNP", "abcdefghjkmn"])(
    "rejects the badly formatted code %s",
    async (code) => {
      await inRollback(async (tx) => {
        const loadId = await insertLoad(tx, validLoad("paid"));
        await expectViolation(tx, "load_codes_format", (sp) =>
          sp.insert(schema.loadCodes).values(loadCode(loadId, { code })),
        );
      });
    },
  );

  it("accepts exactly the characters of CODE_ALPHABET", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      const accepted: string[] = [];
      const rejected: string[] = [];
      for (const char of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ") {
        const code = loadCode(loadId, { code: char.repeat(RULES.CODE_LENGTH), status: "revoked" });
        if (CODE_ALPHABET.includes(char)) {
          await tx.insert(schema.loadCodes).values(code);
          accepted.push(char);
        } else {
          await expectViolation(tx, "load_codes_format", (sp) =>
            sp.insert(schema.loadCodes).values(code),
          );
          rejected.push(char);
        }
      }
      expect(accepted.join("")).toBe(CODE_ALPHABET);
      expect(rejected).toEqual(["0", "1", "I", "L", "O"]);
    });
  });

  it("allows one active code per load and never repeats a code", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      await tx
        .insert(schema.loadCodes)
        .values([
          loadCode(loadId, { status: "revoked" }),
          loadCode(loadId, { code: "PQRSTUVWXYZ2" }),
        ]);
      await expectViolation(tx, "load_codes_one_active_per_load", (sp) =>
        sp.insert(schema.loadCodes).values(loadCode(loadId, { code: "23456789ABCD" })),
      );

      const otherLoadId = await insertLoad(tx, { ...validLoad("paid"), shipperId: OTHER_SHIPPER });
      await expectViolation(tx, "load_codes_code_unique", (sp) =>
        sp.insert(schema.loadCodes).values(loadCode(otherLoadId)),
      );
    });
  });

  it.each<[string, Partial<LoadCode>]>([
    ["revoked_by", { revokedBy: "shipper" }],
    ["revoked_at", { revokedAt: new Date("2026-01-02T11:00:00Z") }],
  ])(
    "rejects rewriting %s of a revoked code (load_codes_revoked_immutable)",
    async (_label, changes) => {
      await inRollback(async (tx) => {
        const loadId = await insertLoad(tx, validLoad("paid"));
        const [code] = await tx
          .insert(schema.loadCodes)
          .values(loadCode(loadId, { status: "revoked", revokedAt: USED_AT, revokedBy: "driver" }))
          .returning({ id: schema.loadCodes.id });
        if (!code) throw new Error("insert returned no row");
        await expectViolation(tx, "load_codes_revoked_immutable", (sp) =>
          sp.update(schema.loadCodes).set(changes).where(eq(schema.loadCodes.id, code.id)),
        );
      });
    },
  );
});

describe("tracking points", () => {
  it("ignores points that were already uploaded", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("tracking"));
      const first = {
        loadId,
        recordedAt: new Date("2026-01-01T12:01:00Z"),
        lat: -23.5,
        lng: -46.6,
      };
      const second = { ...first, recordedAt: new Date("2026-01-01T12:02:00Z") };

      const sent = await tx
        .insert(schema.trackingPoints)
        .values(first)
        .onConflictDoNothing()
        .returning();
      expect(sent).toHaveLength(1);

      const retried = await tx
        .insert(schema.trackingPoints)
        .values([first, second])
        .onConflictDoNothing()
        .returning();
      expect(retried.map((point) => point.recordedAt)).toEqual([second.recordedAt]);

      const otherLoadId = await insertLoad(tx, { ...validLoad("paid"), shipperId: OTHER_SHIPPER });
      const otherLoad = await tx
        .insert(schema.trackingPoints)
        .values({ ...first, loadId: otherLoadId })
        .onConflictDoNothing()
        .returning();
      expect(otherLoad).toHaveLength(1);
    });
  });

  it.each<[string, { lat: number; lng: number }]>([
    ["lat -90, lng -180", { lat: -90, lng: -180 }],
    ["lat 90, lng 180", { lat: 90, lng: 180 }],
  ])("accepts a point at %s", async (_label, coordinates) => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("tracking"));
      await tx.insert(schema.trackingPoints).values({
        loadId,
        recordedAt: new Date("2026-01-01T12:01:00Z"),
        ...coordinates,
      });
    });
  });

  it.each<[string, string, { lat?: number; lng?: number; accuracyMeters?: number }]>([
    ["tracking_points_coordinates_valid", "lat 91", { lat: 91 }],
    ["tracking_points_coordinates_valid", "lng -181", { lng: -181 }],
    ["tracking_points_accuracy_non_negative", "accuracy -1", { accuracyMeters: -1 }],
    ["tracking_points_accuracy_non_negative", "accuracy NaN", { accuracyMeters: Number.NaN }],
    [
      "tracking_points_accuracy_non_negative",
      "accuracy Infinity",
      { accuracyMeters: Number.POSITIVE_INFINITY },
    ],
    [
      "tracking_points_accuracy_non_negative",
      "accuracy -Infinity",
      { accuracyMeters: Number.NEGATIVE_INFINITY },
    ],
  ])("rejects with %s: %s", async (constraint, _label, changes) => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("tracking"));
      await expectViolation(tx, constraint, (sp) =>
        sp.insert(schema.trackingPoints).values({
          loadId,
          recordedAt: new Date("2026-01-01T12:01:00Z"),
          lat: -23.5,
          lng: -46.6,
          ...changes,
        }),
      );
    });
  });
});

/** A valid `sha256` in lowercase hex. */
const TOKEN_HASH = "a".repeat(64);

describe("sessions", () => {
  it("accepts a lowercase hex sha256 with a deadline after its creation", async () => {
    await inRollback(async (tx) => {
      await tx.insert(schema.sessions).values({
        userId: DRIVER,
        tokenHash: TOKEN_HASH,
        expiresAt: sql`now() + interval '30 days'`,
      });
    });
  });

  it.each([
    ["the raw 43-character token", "A".repeat(43)],
    ["uppercase hex", "A".repeat(64)],
    ["63 characters", "a".repeat(63)],
  ])("rejects %s as token_hash", async (_label, tokenHash) => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "sessions_token_hash_format", (sp) =>
        sp.insert(schema.sessions).values({
          userId: DRIVER,
          tokenHash,
          expiresAt: sql`now() + interval '30 days'`,
        }),
      );
    });
  });

  it("rejects a deadline that is not after the creation", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "sessions_expires_after_created", (sp) =>
        sp.insert(schema.sessions).values({
          userId: DRIVER,
          tokenHash: TOKEN_HASH,
          expiresAt: sql`now()`,
        }),
      );
    });
  });

  it("rejects a repeated token_hash, even for another user", async () => {
    await inRollback(async (tx) => {
      const session = { tokenHash: TOKEN_HASH, expiresAt: sql`now() + interval '30 days'` };
      await tx.insert(schema.sessions).values({ ...session, userId: DRIVER });
      await expectViolation(tx, "sessions_token_hash_unique", (sp) =>
        sp.insert(schema.sessions).values({ ...session, userId: SHIPPER }),
      );
    });
  });
});

describe("terms acceptances", () => {
  it.each([1, 32])("accepts a version of %i characters", async (length) => {
    await inRollback(async (tx) => {
      await tx
        .insert(schema.termsAcceptances)
        .values({ userId: DRIVER, termsVersion: "v".repeat(length) });
    });
  });

  it.each([0, 33])("rejects a version of %i characters", async (length) => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "terms_acceptances_version_length", (sp) =>
        sp
          .insert(schema.termsAcceptances)
          .values({ userId: DRIVER, termsVersion: "v".repeat(length) }),
      );
    });
  });

  it("allows one acceptance per user and version", async () => {
    await inRollback(async (tx) => {
      await tx.insert(schema.termsAcceptances).values([
        { userId: DRIVER, termsVersion: "2027-01-01" },
        { userId: DRIVER, termsVersion: "2027-06-01" },
        { userId: SHIPPER, termsVersion: "2027-01-01" },
      ]);
      await expectViolation(tx, "terms_acceptances_user_version_unique", (sp) =>
        sp.insert(schema.termsAcceptances).values({ userId: DRIVER, termsVersion: "2027-01-01" }),
      );
    });
  });

  it.each<[string, Partial<typeof schema.termsAcceptances.$inferInsert>]>([
    ["terms_version", { termsVersion: "2027-06-01" }],
    ["accepted_at", { acceptedAt: new Date("2020-01-01T00:00:00Z") }],
  ])("rejects an UPDATE of %s (terms_acceptances_immutable)", async (_label, changes) => {
    await inRollback(async (tx) => {
      const [row] = await tx
        .insert(schema.termsAcceptances)
        .values({ userId: DRIVER, termsVersion: "2027-01-01" })
        .returning({ id: schema.termsAcceptances.id });
      if (!row) throw new Error("insert returned no row");
      await expectViolation(tx, "terms_acceptances_immutable", (sp) =>
        sp
          .update(schema.termsAcceptances)
          .set(changes)
          .where(eq(schema.termsAcceptances.id, row.id)),
      );
    });
  });

  it("still allows a DELETE (decided by plan 0008)", async () => {
    await inRollback(async (tx) => {
      await tx
        .insert(schema.termsAcceptances)
        .values({ userId: DRIVER, termsVersion: "2027-01-01" });
      const deleted = await tx
        .delete(schema.termsAcceptances)
        .where(eq(schema.termsAcceptances.userId, DRIVER))
        .returning();
      expect(deleted).toHaveLength(1);
    });
  });
});

describe("auth_throttles", () => {
  const KEY_HASH = "a".repeat(64);
  type Throttle = typeof schema.authThrottles.$inferInsert;
  const throttle = (changes: Partial<Record<keyof Throttle, unknown>>) =>
    ({
      scope: "login_ip",
      keyHash: KEY_HASH,
      attempts: 1,
      expiresAt: EXPIRES_AT,
      ...changes,
    }) as Throttle;

  it.each([
    ["a plain email", "ana@example.com"],
    ["uppercase hex", "A".repeat(64)],
  ])("rejects %s as key_hash (auth_throttles_key_hash_format)", async (_label, keyHash) => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "auth_throttles_key_hash_format", (sp) =>
        sp.insert(schema.authThrottles).values(throttle({ keyHash })),
      );
    });
  });

  it("rejects 0 attempts (auth_throttles_attempts_valid)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "auth_throttles_attempts_valid", (sp) =>
        sp.insert(schema.authThrottles).values(throttle({ attempts: 0 })),
      );
    });
  });

  it("accepts exactly the scopes of THROTTLE_RULES (auth_throttles_scope_valid)", async () => {
    await inRollback(async (tx) => {
      const accepted: string[] = [];
      for (const scope of [
        "login_ip",
        "login_email_ip",
        "login_email",
        "signup_ip",
        "reset_request_ip",
        "reset_request_email",
        "verify_request_email",
        "reset_confirm_ip",
        "verify_confirm_ip",
        "delete_account_email",
        "link_code_email",
        "tracking_points_email",
        "wallet_password_email",
        "export_account_email",
        "admin_login_ip",
        "admin_login_email",
        "admin_verify_ip",
        "admin_verify_admin",
        "admin_reveal_email",
        "admin_view_points_email",
        "admin_view_receipt_email",
        "login",
      ]) {
        const values = throttle({ scope });
        if (scope in THROTTLE_RULES) {
          await tx.insert(schema.authThrottles).values(values);
          accepted.push(scope);
        } else {
          await expectViolation(tx, "auth_throttles_scope_valid", (sp) =>
            sp.insert(schema.authThrottles).values(values),
          );
        }
      }
      expect(accepted.sort()).toEqual(Object.keys(THROTTLE_RULES).sort());
    });
  });
});

describe("email_tokens", () => {
  type EmailToken = typeof schema.emailTokens.$inferInsert;
  const emailToken = (changes: Partial<Record<keyof EmailToken, unknown>>) =>
    ({
      userId: DRIVER,
      purpose: "password_reset",
      tokenHash: TOKEN_HASH,
      expiresAt: sql`now() + interval '1 hour'`,
      ...changes,
    }) as EmailToken;

  it.each([
    ["the raw 43-character token", "A".repeat(43)],
    ["uppercase hex", "A".repeat(64)],
  ])("rejects %s as token_hash (email_tokens_token_hash_format)", async (_label, tokenHash) => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "email_tokens_token_hash_format", (sp) =>
        sp.insert(schema.emailTokens).values(emailToken({ tokenHash })),
      );
    });
  });

  it("accepts exactly the purposes of EMAIL_TOKEN_TTL_MINUTES (email_tokens_purpose_valid)", async () => {
    await inRollback(async (tx) => {
      const accepted: string[] = [];
      for (const [i, purpose] of ["password_reset", "email_verification", "reset"].entries()) {
        const values = emailToken({ purpose, tokenHash: String(i).repeat(64) });
        if (purpose in EMAIL_TOKEN_TTL_MINUTES) {
          await tx.insert(schema.emailTokens).values(values);
          accepted.push(purpose);
        } else {
          await expectViolation(tx, "email_tokens_purpose_valid", (sp) =>
            sp.insert(schema.emailTokens).values(values),
          );
        }
      }
      expect(accepted.sort()).toEqual(Object.keys(EMAIL_TOKEN_TTL_MINUTES).sort());
    });
  });

  it("rejects a deadline in the past (email_tokens_expires_after_created)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "email_tokens_expires_after_created", (sp) =>
        sp
          .insert(schema.emailTokens)
          .values(emailToken({ expiresAt: sql`now() - interval '1 minute'` })),
      );
    });
  });

  it("accepts several tokens of the same user and purpose", async () => {
    await inRollback(async (tx) => {
      await tx
        .insert(schema.emailTokens)
        .values([
          emailToken({ tokenHash: "a".repeat(64) }),
          emailToken({ tokenHash: "b".repeat(64) }),
        ]);
    });
  });

  it("rejects a repeated token_hash, even for another user (email_tokens_token_hash_unique)", async () => {
    await inRollback(async (tx) => {
      await tx.insert(schema.emailTokens).values(emailToken({}));
      await expectViolation(tx, "email_tokens_token_hash_unique", (sp) =>
        sp.insert(schema.emailTokens).values(emailToken({ userId: SHIPPER })),
      );
    });
  });
});

describe("account deletion inventory (plan 0008, decision 11)", () => {
  const { usersColumns, userForeignKeys } = ACCOUNT_DELETION_INVENTORY;

  it("declares exactly the columns of users", async () => {
    const rows = await db.execute<{ name: string }>(
      sql`select column_name as name from information_schema.columns
        where table_schema = current_schema() and table_name = 'users'`,
    );
    expect(rows.map((row) => row.name).sort()).toEqual(Object.keys(usersColumns).sort());
  });

  it("declares exactly the foreign keys that point to users", async () => {
    const rows = await db.execute<{ fk: string }>(
      sql`select c.conrelid::regclass::text || '.' || a.attname as fk
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
        where c.contype = 'f' and c.confrelid = 'users'::regclass`,
    );
    expect(rows.map((row) => row.fk).sort()).toEqual(Object.keys(userForeignKeys).sort());
  });

  it("has assert_user_active exactly on the guarded foreign keys", async () => {
    const rows = await db.execute<{ fk: string }>(
      sql`select t.tgrelid::regclass::text || '.' ||
          substring(pg_get_triggerdef(t.oid) from 'assert_user_active[(]''([a-z_]+)''[)]') as fk
        from pg_trigger t
        join pg_proc p on p.oid = t.tgfoid
        where p.proname = 'assert_user_active' and not t.tgisinternal`,
    );
    const guarded = Object.entries(userForeignKeys)
      .filter(([, fate]) => fate.guard)
      .map(([fk]) => fk);
    expect(rows.map((row) => row.fk).sort()).toEqual(guarded.sort());
  });
});

describe("notification outbox (part 08)", () => {
  const KINDS = [
    "driver_linked",
    "tracking_started",
    "load_completed",
    "reward_pending",
    "load_unproven",
    "load_cancelled",
    "address_edited",
    "driver_released",
    "reward_available",
    "reward_held",
    "reward_released",
    "reward_forfeited",
  ] as const;
  type Outbox = typeof schema.notificationOutbox.$inferInsert;

  function outbox(loadId: string, changes: Partial<Outbox> = {}): Outbox {
    return {
      userId: SHIPPER,
      kind: "driver_linked",
      loadId,
      dedupeKey: `test:${randomUUID()}`,
      ...changes,
    };
  }

  it("accepts exactly the twelve kinds", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      const accepted: string[] = [];
      for (const kind of [...KINDS, "unknown"]) {
        if ((KINDS as readonly string[]).includes(kind)) {
          await tx
            .insert(schema.notificationOutbox)
            .values(outbox(loadId, { kind: kind as Outbox["kind"] }));
          accepted.push(kind);
        } else {
          await expectViolation(tx, "notification_outbox_kind_valid", (sp) =>
            sp
              .insert(schema.notificationOutbox)
              .values(outbox(loadId, { kind: kind as Outbox["kind"] })),
          );
        }
      }
      expect(accepted).toEqual([...KINDS]);
    });
  });

  it.each<[string, string, Partial<Outbox>]>([
    ["notification_outbox_status_valid", "an unknown status", { status: "skipped" as never }],
    ["notification_outbox_dedupe_key_length", "an empty key", { dedupeKey: "" }],
    ["notification_outbox_attempts_valid", "attempts 6", { attempts: 6 }],
    ["notification_outbox_attempts_valid", "attempts -1", { attempts: -1 }],
    ["notification_outbox_sent_at_matches_status", "sent without sentAt", { status: "sent" }],
    ["notification_outbox_sent_at_matches_status", "pending with sentAt", { sentAt: new Date() }],
    [
      "notification_outbox_sent_at_matches_status",
      "failed with sentAt",
      { status: "failed", sentAt: new Date() },
    ],
  ])("rejects with %s: %s", async (constraint, _label, changes) => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      await expectViolation(tx, constraint, (sp) =>
        sp.insert(schema.notificationOutbox).values(outbox(loadId, changes)),
      );
    });
  });

  it("rejects a repeated dedupe key", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      const row = outbox(loadId, { dedupeKey: "driver_linked:same" });
      await tx.insert(schema.notificationOutbox).values(row);
      await expectViolation(tx, "notification_outbox_dedupe_key_unique", (sp) =>
        sp.insert(schema.notificationOutbox).values(row),
      );
    });
  });

  it("allows the delivery transitions and rejects rewriting events or leaving a final status", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      const [row] = await tx
        .insert(schema.notificationOutbox)
        .values(outbox(loadId))
        .returning({ id: schema.notificationOutbox.id });
      if (!row) throw new Error("insert returned no row");
      await expectViolation(tx, "notification_outbox_guard", (sp) =>
        sp
          .update(schema.notificationOutbox)
          .set({ kind: "tracking_started" })
          .where(eq(schema.notificationOutbox.id, row.id)),
      );
      await expectViolation(tx, "notification_outbox_guard", (sp) =>
        sp
          .update(schema.notificationOutbox)
          .set({ nextAttemptAt: sql`now() + interval '1 minute'` })
          .where(eq(schema.notificationOutbox.id, row.id)),
      );
      await expectViolation(tx, "notification_outbox_guard", (sp) =>
        sp
          .update(schema.notificationOutbox)
          .set({ attempts: 2 })
          .where(eq(schema.notificationOutbox.id, row.id)),
      );
      await tx
        .update(schema.notificationOutbox)
        .set({ attempts: 1, nextAttemptAt: sql`now() + interval '2 minutes'` })
        .where(eq(schema.notificationOutbox.id, row.id));
      await tx
        .update(schema.notificationOutbox)
        .set({ status: "sent", sentAt: sql`now()` })
        .where(eq(schema.notificationOutbox.id, row.id));
      await expectViolation(tx, "notification_outbox_guard", (sp) =>
        sp
          .update(schema.notificationOutbox)
          .set({ status: "pending" })
          .where(eq(schema.notificationOutbox.id, row.id)),
      );
    });
  });

  it("allows a skipped recipient (failed with attempts unchanged)", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("paid"));
      const [row] = await tx
        .insert(schema.notificationOutbox)
        .values(outbox(loadId))
        .returning({ id: schema.notificationOutbox.id });
      if (!row) throw new Error("insert returned no row");
      await tx
        .update(schema.notificationOutbox)
        .set({ status: "failed" })
        .where(eq(schema.notificationOutbox.id, row.id));
      const [updated] = await tx
        .select()
        .from(schema.notificationOutbox)
        .where(eq(schema.notificationOutbox.id, row.id));
      expect(updated).toMatchObject({ status: "failed", attempts: 0, sentAt: null });
    });
  });
});

describe("payments (plan 0019)", () => {
  type Charge = typeof schema.pixCharges.$inferInsert;
  type Entry = typeof schema.shipperCreditEntries.$inferInsert;

  const PRICE: number = RULES.LOAD_PRICE_CENTS;
  const UNKNOWN_ID = "00000000-0000-4000-8000-0000000000ff";
  const SIX_YEARS_AGO = sql`now() - interval '6 years'`;
  const OLD_CHARGE = {
    createdAt: SIX_YEARS_AGO,
    expiresAt: sql`now() - interval '6 years' + interval '1 hour'`,
  };
  const NOT_ISSUED = { providerChargeId: null, copyPasteCode: null };

  const awaitingLoad = (tx: Database, changes: Partial<Load> = {}) =>
    insertLoad(tx, { ...validLoad("awaiting_payment"), ...changes });

  /** Closed before tracking, as a cancellation leaves it. */
  const cancelledLoad = (changes: Partial<Load> = {}): Load => ({
    ...validLoad("closed"),
    outcome: "cancelled",
    trackingStartedAt: null,
    driverId: null,
    ...changes,
  });

  const entry = (
    loadId: string | null,
    kind: Entry["kind"],
    amountCents: number,
    changes: Partial<Entry> = {},
  ): Entry => ({ shipperId: SHIPPER, loadId, kind, amountCents, ...changes });

  /** One price of credit, from a cancelled load with its payment. Returns that load. */
  async function grantCredit(tx: Database, changes: Partial<CreditEntryValues> = {}) {
    const shipperId = changes.shipperId ?? SHIPPER;
    const loadId = await insertPaidLoad(tx, { shipperId, status: "closed" });
    await insertCreditEntry(tx, { ...entry(loadId, "cancelled", PRICE), ...changes });
    return loadId;
  }

  /** A load that pays `cents` of its price with credit, and the entry that takes them. */
  async function applyCredit(tx: Database, cents = PRICE, shipperId = SHIPPER): Promise<string> {
    const loadId = await awaitingLoad(tx, { shipperId, creditAppliedCents: cents });
    await insertCreditEntry(tx, entry(loadId, "applied_to_load", -cents, { shipperId }));
    return loadId;
  }

  async function balanceOf(tx: Database, shipperId = SHIPPER): Promise<number | undefined> {
    const [row] = await tx
      .select()
      .from(schema.shipperCreditBalances)
      .where(eq(schema.shipperCreditBalances.shipperId, shipperId));
    return row?.balanceCents;
  }

  const updateCharge = (tx: Database, id: string, changes: PixChargeValues) =>
    tx.update(schema.pixCharges).set(changes).where(eq(schema.pixCharges.id, id));

  const deleteCharge = (tx: Database, id: string) =>
    tx.delete(schema.pixCharges).where(eq(schema.pixCharges.id, id));

  const deleteEntries = (tx: Database) =>
    tx
      .delete(schema.shipperCreditEntries)
      .where(eq(schema.shipperCreditEntries.shipperId, SHIPPER));

  const deleteBalance = (tx: Database) =>
    tx
      .delete(schema.shipperCreditBalances)
      .where(eq(schema.shipperCreditBalances.shipperId, SHIPPER));

  /** Runs now what the deferred trigger would run at COMMIT. */
  const checkAtCommit = (tx: Database) =>
    tx.execute(sql`set constraints loads_payment_consistent immediate`);

  async function newShipper(): Promise<string> {
    const [user] = await db
      .insert(schema.users)
      .values({ email: `race-${randomUUID()}@example.com`, passwordHash: "hash", role: "shipper" })
      .returning({ id: schema.users.id });
    if (!user) throw new Error("insert returned no row");
    return user.id;
  }

  describe("loads", () => {
    it("rejects a repeated create_request_id of the same shipper only", async () => {
      await inRollback(async (tx) => {
        const createRequestId = randomUUID();
        await awaitingLoad(tx, { createRequestId });
        await awaitingLoad(tx, { createRequestId, shipperId: OTHER_SHIPPER });
        await expectViolation(tx, "loads_shipper_create_request_unique", (sp) =>
          awaitingLoad(sp, { createRequestId }),
        );
      });
    });

    it("keeps the credit applied between 0 and the price (loads_credit_applied_valid)", async () => {
      await inRollback(async (tx) => {
        await awaitingLoad(tx, { creditAppliedCents: 0 });
        await awaitingLoad(tx, { creditAppliedCents: PRICE });
        for (const creditAppliedCents of [-1, PRICE + 1]) {
          await expectViolation(tx, "loads_credit_applied_valid", (sp) =>
            awaitingLoad(sp, { creditAppliedCents }),
          );
        }
      });
    });

    it.each<[string, Partial<Load>]>([
      ["create_request_id", { createRequestId: UNKNOWN_ID }],
      ["credit_applied_cents", { creditAppliedCents: 100 }],
    ])("never changes %s (loads_payment_terms_immutable)", async (_column, changes) => {
      await inRollback(async (tx) => {
        const id = await awaitingLoad(tx);
        await expectViolation(tx, "loads_payment_terms_immutable", (sp) =>
          updateLoad(sp, id, changes),
        );
      });
    });

    it("writes no load, charge or credit entry for a deleted account", async () => {
      await inRollback(async (tx) => {
        const open = await awaitingLoad(tx);
        const cancelled = await insertLoad(tx, cancelledLoad());
        await deleteAccount(tx, SHIPPER);
        await expectViolation(tx, "loads_shipper_active", (sp) => awaitingLoad(sp));
        await expectViolation(tx, "pix_charges_shipper_active", (sp) => insertPixCharge(sp, open));
        await expectViolation(tx, "shipper_credit_entries_shipper_active", (sp) =>
          insertCreditEntry(sp, entry(cancelled, "cancelled", PRICE)),
        );
      });
    });

    it.each<[string, (tx: Database) => Promise<unknown>]>([
      [
        "a paid load whose charge is not paid",
        async (tx) => {
          const id = await awaitingLoad(tx);
          await insertPixCharge(tx, id);
          await updateLoad(tx, id, { status: "paid", paidAt: PAID_AT });
        },
      ],
      ["a Pix part without a charge", (tx) => awaitingLoad(tx)],
      ["credit used without its entry", (tx) => awaitingLoad(tx, { creditAppliedCents: PRICE })],
    ])("refuses at COMMIT %s (loads_payment_consistent)", async (_label, write) => {
      await inRollback(async (tx) => {
        await expectViolation(tx, "loads_payment_consistent", async (sp) => {
          await write(sp);
          await checkAtCommit(sp);
        });
      });
    });

    it.each<[string, number]>([
      ["by Pix", 0],
      ["partly with credit", 500],
      ["entirely with credit", PRICE],
    ])("accepts at COMMIT a load paid %s", async (_label, credit) => {
      await inRollback(async (tx) => {
        await grantCredit(tx);
        const id = credit > 0 ? await applyCredit(tx, credit) : await awaitingLoad(tx);
        const base = PRICE - credit;
        if (base > 0) {
          const chargeId = await insertPixCharge(tx, id, { baseCents: base, totalCents: base });
          await updateCharge(tx, chargeId, { status: "paid", paidAt: PAID_AT });
        }
        await updateLoad(tx, id, { status: "paid", paidAt: PAID_AT });
        await checkAtCommit(tx);
      });
    });

    it("enforces it at the real COMMIT, after the load, the entry and the charge", async () => {
      const shipperId = await newShipper();
      await grantCredit(db, { shipperId });

      await db.transaction(async (tx) => {
        const id = await applyCredit(tx, 500, shipperId);
        await insertPixCharge(tx, id, { baseCents: PRICE - 500, totalCents: PRICE - 500 });
      });
      await expect(
        db.transaction(async (tx) => {
          await insertLoad(tx, { ...validLoad("paid"), shipperId });
        }),
      ).rejects.toMatchObject({ constraint_name: "loads_payment_consistent" });
      expect(await balanceOf(db, shipperId)).toBe(PRICE - 500);
    });
  });

  describe("pix charges", () => {
    it.each<[string, number, Partial<Charge>]>([
      ["a total that is not base + fee", 0, { feeCents: 10 }],
      ["a negative fee", 0, { feeCents: -1, totalCents: PRICE - 1 }],
      ["a zero Pix part", PRICE, { baseCents: 0, totalCents: 0 }],
    ])("rejects %s (pix_charges_amounts_valid)", async (_label, creditAppliedCents, values) => {
      await inRollback(async (tx) => {
        const id = await awaitingLoad(tx, { creditAppliedCents });
        await expectViolation(tx, "pix_charges_amounts_valid", (sp) =>
          insertPixCharge(sp, id, values),
        );
      });
    });

    it("charges exactly what the credit did not cover, of a load awaiting payment", async () => {
      await inRollback(async (tx) => {
        const partly = await awaitingLoad(tx, { creditAppliedCents: 500 });
        const covered = await awaitingLoad(tx, { creditAppliedCents: PRICE });
        const paid = await insertLoad(tx, validLoad("paid"));
        for (const id of [partly, covered, paid]) {
          await expectViolation(tx, "pix_charges_matches_load", (sp) => insertPixCharge(sp, id));
        }
        await insertPixCharge(tx, partly, { baseCents: 1000, feeCents: 10, totalCents: 1010 });
      });
    });

    it.each<[string, string, Partial<Charge>]>([
      ["pix_charges_issued_matches_status", "creating with an id", { status: "creating" }],
      ["pix_charges_issued_matches_status", "pending without an id", NOT_ISSUED],
      [
        "pix_charges_issued_matches_status",
        "paid without an id",
        { ...NOT_ISSUED, status: "paid", paidAt: PAID_AT },
      ],
      ["pix_charges_issued_pair", "an id without the code", { copyPasteCode: null }],
      ["pix_charges_paid_at_matches_status", "paid without paid_at", { status: "paid" }],
      ["pix_charges_paid_at_matches_status", "pending with paid_at", { paidAt: PAID_AT }],
      ["pix_charges_status_valid", "an unknown status", { status: "invalid" as never }],
      ["pix_charges_provider_valid", "an unknown provider", { provider: "invalid" as never }],
      ["pix_charges_provider_charge_id_length", "an empty id", { providerChargeId: "" }],
      [
        "pix_charges_provider_charge_id_length",
        "a 129-character id",
        { providerChargeId: "x".repeat(129) },
      ],
      [
        "pix_charges_copy_paste_length",
        "a 1025-character code",
        { copyPasteCode: "x".repeat(1025) },
      ],
      [
        "pix_charges_expires_after_created",
        "a deadline not after the creation",
        { createdAt: PAID_AT, expiresAt: PAID_AT },
      ],
    ])("rejects with %s: %s", async (constraint, _label, values) => {
      await inRollback(async (tx) => {
        const id = await awaitingLoad(tx);
        await expectViolation(tx, constraint, (sp) => insertPixCharge(sp, id, values));
      });
    });

    it.each<[string, Partial<Charge>]>([
      ["creating", { ...NOT_ISSUED, status: "creating" }],
      ["paid", { status: "paid", paidAt: PAID_AT }],
      ["expired with an id", { status: "expired" }],
      ["expired without an id", { ...NOT_ISSUED, status: "expired" }],
      ["failed with an id", { status: "failed" }],
      ["failed without an id", { ...NOT_ISSUED, status: "failed" }],
      [
        "the longest id and code",
        { providerChargeId: "x".repeat(128), copyPasteCode: "x".repeat(1024) },
      ],
    ])("accepts a charge %s", async (_label, values) => {
      await inRollback(async (tx) => {
        await insertPixCharge(tx, await awaitingLoad(tx), values);
      });
    });

    it("accepts in pix_charges_provider_valid the providers of PIX_PROVIDER_NAMES", async () => {
      const [row] = await db.execute<{ definition: string }>(sql`
        select pg_get_constraintdef(oid) as definition
        from pg_constraint where conname = 'pix_charges_provider_valid'`);
      const values = [...(row?.definition ?? "").matchAll(/'([^']*)'/g)].map((match) => match[1]);

      expect(values).toEqual([...PIX_PROVIDER_NAMES]);
    });

    it("allows one charge per load and never repeats a provider id", async () => {
      await inRollback(async (tx) => {
        const first = await awaitingLoad(tx);
        await insertPixCharge(tx, first, { providerChargeId: "same" });
        await expectViolation(tx, "pix_charges_load_unique", (sp) => insertPixCharge(sp, first));
        const second = await awaitingLoad(tx);
        await expectViolation(tx, "pix_charges_provider_charge_unique", (sp) =>
          insertPixCharge(sp, second, { providerChargeId: "same" }),
        );
      });
    });

    it.each<[string, PixChargeValues]>([
      ["load_id", { loadId: UNKNOWN_ID }],
      ["provider", { provider: "other" as never }],
      ["base_cents", { baseCents: 1 }],
      ["fee_cents", { feeCents: 1 }],
      ["total_cents", { totalCents: 1 }],
      ["expires_at", { expiresAt: sql`now() + interval '1 day'` }],
      ["created_at", { createdAt: PAID_AT }],
    ])("never changes %s (pix_charges_terms_immutable)", async (_column, changes) => {
      await inRollback(async (tx) => {
        const id = await insertPixCharge(tx, await awaitingLoad(tx));
        await expectViolation(tx, "pix_charges_terms_immutable", (sp) =>
          updateCharge(sp, id, changes),
        );
      });
    });

    it("writes the provider's answer once", async () => {
      await inRollback(async (tx) => {
        const id = await insertPixCharge(tx, await awaitingLoad(tx), {
          ...NOT_ISSUED,
          status: "creating",
        });
        await updateCharge(tx, id, {
          status: "expired",
          providerChargeId: "first",
          copyPasteCode: "code",
        });
        for (const changes of [
          { providerChargeId: "other" },
          { copyPasteCode: "other" },
          NOT_ISSUED,
        ]) {
          await expectViolation(tx, "pix_charges_terms_immutable", (sp) =>
            updateCharge(sp, id, changes),
          );
        }
      });
    });

    it.each<["paid" | "expired" | "failed", PixChargeValues[]]>([
      ["paid", [{ status: "expired", paidAt: null }, { paidAt: STARTED_AT }]],
      ["expired", [{ status: "pending" }, { status: "paid", paidAt: PAID_AT }]],
      ["failed", [{ status: "expired" }, { paidAt: PAID_AT }]],
    ])("never leaves %s (pix_charges_final_state_immutable)", async (status, attempts) => {
      await inRollback(async (tx) => {
        const paidAt = status === "paid" ? PAID_AT : null;
        const id = await insertPixCharge(tx, await awaitingLoad(tx), { status, paidAt });
        for (const changes of attempts) {
          await expectViolation(tx, "pix_charges_final_state_immutable", (sp) =>
            updateCharge(sp, id, changes),
          );
        }
      });
    });

    it("accepts creating → pending → paid, creating → failed and pending → expired", async () => {
      await inRollback(async (tx) => {
        const creating = { ...NOT_ISSUED, status: "creating" as const };
        const paid = await insertPixCharge(tx, await awaitingLoad(tx), creating);
        await updateCharge(tx, paid, {
          status: "pending",
          providerChargeId: "issued",
          copyPasteCode: "code",
        });
        await updateCharge(tx, paid, { status: "paid", paidAt: PAID_AT });
        const failed = await insertPixCharge(tx, await awaitingLoad(tx), creating);
        await updateCharge(tx, failed, { status: "failed" });
        const expired = await insertPixCharge(tx, await awaitingLoad(tx));
        await updateCharge(tx, expired, { status: "expired" });
      });
    });

    it("is not paid after the load expired (pix_charges_paid_requires_open_load)", async () => {
      await inRollback(async (tx) => {
        const loadId = await awaitingLoad(tx);
        const id = await insertPixCharge(tx, loadId);
        await updateLoad(tx, loadId, { status: "payment_expired" });
        await expectViolation(tx, "pix_charges_paid_requires_open_load", (sp) =>
          updateCharge(sp, id, { status: "paid", paidAt: PAID_AT }),
        );
      });
    });
  });

  describe("shipper credit", () => {
    it("accepts every kind with its sign, keeping balance = sum of the entries", async () => {
      await inRollback(async (tx) => {
        await grantCredit(tx);
        const expiredCode = await insertLoad(tx, cancelledLoad({ outcome: "code_expired" }));
        await insertCreditEntry(tx, entry(expiredCode, "code_expired", PRICE));
        const unpaid = await applyCredit(tx);
        expect(await balanceOf(tx)).toBe(PRICE);
        await updateLoad(tx, unpaid, { status: "payment_expired" });
        await insertCreditEntry(tx, entry(unpaid, "released_from_load", PRICE));
        expect(await balanceOf(tx)).toBe(2 * PRICE);
        await insertCreditEntry(tx, entry(null, "account_deleted_forfeit", -2 * PRICE));
        expect(await balanceOf(tx)).toBe(0);
        expect(await findCreditBalanceMismatches(tx)).toEqual([]);
      });
    });

    // An unknown load is left to the FK by the amounts trigger, so the checks answer.
    it.each<[string, string, Entry]>([
      ["sign_matches_kind", "a negative cancelled", entry(UNKNOWN_ID, "cancelled", -PRICE)],
      ["sign_matches_kind", "a negative code_expired", entry(UNKNOWN_ID, "code_expired", -PRICE)],
      ["sign_matches_kind", "a positive applied", entry(UNKNOWN_ID, "applied_to_load", PRICE)],
      ["sign_matches_kind", "a negative release", entry(UNKNOWN_ID, "released_from_load", -PRICE)],
      ["sign_matches_kind", "a zero amount", entry(UNKNOWN_ID, "cancelled", 0)],
      ["matches_load", "a positive forfeit", entry(null, "account_deleted_forfeit", PRICE)],
      [
        "load_matches_kind",
        "a forfeit with a load",
        entry(UNKNOWN_ID, "account_deleted_forfeit", -1),
      ],
      ["load_matches_kind", "a cancelled without a load", entry(null, "cancelled", PRICE)],
      ["kind_valid", "an unknown kind", entry(UNKNOWN_ID, "invalid" as never, PRICE)],
    ])("rejects with shipper_credit_entries_%s: %s", async (constraint, _label, values) => {
      await inRollback(async (tx) => {
        await expectViolation(tx, `shipper_credit_entries_${constraint}`, (sp) =>
          insertCreditEntry(sp, values),
        );
      });
    });

    it.each<[string, (tx: Database) => Promise<Entry>]>([
      [
        "for a shipper who does not own the load",
        async (tx) => {
          const id = await insertLoad(tx, cancelledLoad());
          return entry(id, "cancelled", PRICE, { shipperId: OTHER_SHIPPER });
        },
      ],
      [
        "applying another amount than the load says",
        async (tx) => {
          const id = await awaitingLoad(tx, { creditAppliedCents: 500 });
          return entry(id, "applied_to_load", -400);
        },
      ],
      [
        "applying to a load no longer awaiting payment",
        async (tx) => {
          const id = await insertLoad(tx, { ...validLoad("paid"), creditAppliedCents: 500 });
          return entry(id, "applied_to_load", -500);
        },
      ],
      [
        "granting another amount than the price",
        async (tx) => entry(await insertLoad(tx, cancelledLoad()), "cancelled", PRICE + 1),
      ],
      [
        "granting before the outcome is written",
        async (tx) => entry(await insertLoad(tx, validLoad("paid")), "cancelled", PRICE),
      ],
      [
        "granting for another outcome",
        async (tx) => entry(await insertLoad(tx, cancelledLoad()), "code_expired", PRICE),
      ],
      [
        "releasing credit that was never applied",
        async (tx) => {
          const changes = { ...validLoad("payment_expired"), creditAppliedCents: 500 };
          return entry(await insertLoad(tx, changes), "released_from_load", 500);
        },
      ],
      [
        "releasing while the load still awaits payment",
        async (tx) => {
          await grantCredit(tx);
          return entry(await applyCredit(tx), "released_from_load", PRICE);
        },
      ],
      [
        "releasing another amount than applied",
        async (tx) => {
          await grantCredit(tx);
          const id = await applyCredit(tx, 500);
          await updateLoad(tx, id, { status: "payment_expired" });
          return entry(id, "released_from_load", PRICE);
        },
      ],
    ])("rejects an entry %s (shipper_credit_entries_matches_load)", async (_label, prepare) => {
      await inRollback(async (tx) => {
        const values = await prepare(tx);
        await expectViolation(tx, "shipper_credit_entries_matches_load", (sp) =>
          insertCreditEntry(sp, values),
        );
      });
    });

    it("forfeits exactly the whole balance, once per shipper", async () => {
      await inRollback(async (tx) => {
        const forfeit = (cents: number) => entry(null, "account_deleted_forfeit", -cents);
        await grantCredit(tx);
        await expectViolation(tx, "shipper_credit_entries_matches_load", (sp) =>
          insertCreditEntry(sp, forfeit(1000)),
        );
        await insertCreditEntry(tx, forfeit(PRICE));
        expect(await balanceOf(tx)).toBe(0);
        await grantCredit(tx);
        await expectViolation(tx, "shipper_credit_entries_one_forfeit_per_shipper", (sp) =>
          insertCreditEntry(sp, forfeit(PRICE)),
        );
      });
    });

    it("gives credit once per load", async () => {
      await inRollback(async (tx) => {
        const id = await grantCredit(tx);
        await expectViolation(tx, "shipper_credit_entries_load_kind_unique", (sp) =>
          insertCreditEntry(sp, entry(id, "cancelled", PRICE)),
        );
        // The amounts trigger already refuses a second kind (a load has one outcome); switch it off,
        // inside this rolled back transaction, to prove the index holds on its own.
        await tx.execute(
          sql`alter table shipper_credit_entries disable trigger shipper_credit_entries_matches_load`,
        );
        await expectViolation(tx, "shipper_credit_entries_one_origin_per_load", (sp) =>
          insertCreditEntry(sp, entry(id, "code_expired", PRICE)),
        );
      });
    });

    it("never uses credit beyond the balance (shipper_credit_balances_non_negative)", async () => {
      await inRollback(async (tx) => {
        await expectViolation(tx, "shipper_credit_balances_non_negative", (sp) => applyCredit(sp));
        const written = await tx
          .select()
          .from(schema.shipperCreditEntries)
          .where(eq(schema.shipperCreditEntries.shipperId, SHIPPER));
        expect(written).toEqual([]);
        await grantCredit(tx);
        await applyCredit(tx);
        await expectViolation(tx, "shipper_credit_balances_non_negative", (sp) => applyCredit(sp));
        expect(await balanceOf(tx)).toBe(0);
      });
    });

    it("only grows (shipper_credit_entries_append_only)", async () => {
      await inRollback(async (tx) => {
        await grantCredit(tx);
        await expectViolation(tx, "shipper_credit_entries_append_only", (sp) =>
          sp.update(schema.shipperCreditEntries).set({ amountCents: 1 }),
        );
        expect(await balanceOf(tx)).toBe(PRICE);
      });
    });

    it("writes the balance only through entries (shipper_credit_balances_via_entries)", async () => {
      await inRollback(async (tx) => {
        await grantCredit(tx);
        for (const write of [
          sql`insert into shipper_credit_balances (shipper_id, balance_cents) values (${SHIPPER}, 1)`,
          sql`update shipper_credit_balances set balance_cents = 9000 where shipper_id = ${SHIPPER}`,
          sql`delete from shipper_credit_balances where shipper_id = ${SHIPPER}`,
        ]) {
          await expectViolation(tx, "shipper_credit_balances_via_entries", (sp) =>
            sp.execute(write),
          );
        }
        expect(await balanceOf(tx)).toBe(PRICE);
      });
    });

    it("reports a balance that differs from its ledger (findCreditBalanceMismatches)", async () => {
      await inRollback(async (tx) => {
        await grantCredit(tx);
        await tx.execute(
          sql`alter table shipper_credit_balances disable trigger shipper_credit_balances_via_entries`,
        );
        await tx.update(schema.shipperCreditBalances).set({ balanceCents: 1 });
        expect(await findCreditBalanceMismatches(tx)).toContainEqual({
          shipperId: SHIPPER,
          balanceCents: 1,
          entriesCents: PRICE,
        });
      });
    });
  });

  describe("retention (rules 3 and 13)", () => {
    it.each<[string, PixChargeValues]>([
      ["expired 6 years ago", { ...OLD_CHARGE, status: "expired" }],
      ["paid 6 years ago", { ...OLD_CHARGE, status: "paid", paidAt: SIX_YEARS_AGO }],
    ])("deletes a charge %s", async (_label, values) => {
      await inRollback(async (tx) => {
        const id = await insertPixCharge(tx, await awaitingLoad(tx), values);
        expect(await deleteCharge(tx, id).returning()).toHaveLength(1);
      });
    });

    it.each<[string, PixChargeValues]>([
      ["a recent expired charge", { status: "expired" }],
      ["a recent paid charge", { ...OLD_CHARGE, status: "paid", paidAt: sql`now()` }],
      ["an old charge still open", OLD_CHARGE],
    ])("keeps %s (pix_charges_retention)", async (_label, values) => {
      await inRollback(async (tx) => {
        const id = await insertPixCharge(tx, await awaitingLoad(tx), values);
        await expectViolation(tx, "pix_charges_retention", (sp) => deleteCharge(sp, id));
      });
    });

    const old = { createdAt: SIX_YEARS_AGO };
    const forfeit = { ...entry(null, "account_deleted_forfeit", -PRICE), ...old };

    it("deletes an old zeroed ledger only whole, then its balance", async () => {
      await inRollback(async (tx) => {
        await grantCredit(tx, old);
        await insertCreditEntry(tx, forfeit);
        await expectViolation(tx, "shipper_credit_entries_whole_ledger", (sp) =>
          sp
            .delete(schema.shipperCreditEntries)
            // Only this shipper: other test files write forfeits of their own.
            .where(
              and(
                eq(schema.shipperCreditEntries.shipperId, SHIPPER),
                eq(schema.shipperCreditEntries.kind, "account_deleted_forfeit"),
              ),
            ),
        );
        expect(await deleteEntries(tx).returning()).toHaveLength(2);
        expect(await deleteBalance(tx).returning()).toHaveLength(1);
      });
    });

    it("keeps an old ledger with a balance, and its balance", async () => {
      await inRollback(async (tx) => {
        await grantCredit(tx, old);
        await expectViolation(tx, "shipper_credit_entries_retention", deleteEntries);
        await expectViolation(tx, "shipper_credit_balances_via_entries", deleteBalance);
      });
    });

    it("keeps a zeroed ledger with a recent entry", async () => {
      await inRollback(async (tx) => {
        await grantCredit(tx, old);
        await insertCreditEntry(tx, { ...forfeit, createdAt: new Date() });
        await expectViolation(tx, "shipper_credit_entries_retention", deleteEntries);
      });
    });

    // TRUNCATE locks whole tables while other test files write them. Giving up before the deadlock
    // detector runs (1 s) keeps those files from being picked as the victim; the test then retries.
    const TRUNCATE_LOCK_TIMEOUT = sql`set local lock_timeout = '500ms'`;
    const TRUNCATE_OPTIONS = { retry: 5 };

    it.each([
      "pix_charges",
      "pix_payments",
      "pix_charge_reversals",
      "shipper_credit_entries",
      "shipper_credit_balances",
    ])("refuses TRUNCATE of %s", TRUNCATE_OPTIONS, async (table) => {
      await inRollback(async (tx) => {
        await tx.execute(TRUNCATE_LOCK_TIMEOUT);
        await expectViolation(tx, `${table}_no_truncate`, (sp) =>
          // `cascade`: without it Postgres refuses a referenced table before any trigger.
          sp.execute(sql`truncate ${sql.identifier(table)} cascade`),
        );
      });
    });

    it("refuses TRUNCATE loads CASCADE", TRUNCATE_OPTIONS, async () => {
      await inRollback(async (tx) => {
        await tx.execute(TRUNCATE_LOCK_TIMEOUT);
        await expect(
          tx.transaction(async (sp) => {
            await sp.execute(sql`truncate loads cascade`);
          }),
        ).rejects.toMatchObject({
          cause: { constraint_name: expect.stringMatching(/_no_truncate$/) },
        });
      });
    });
  });

  it("indexes the shipper's list and the loads awaiting payment", async () => {
    const rows = await db.execute<{ name: string }>(
      sql`select indexname as name from pg_indexes where tablename = 'loads'`,
    );
    const names = rows.map((row) => row.name);
    expect(names).toContain("loads_shipper_created_idx");
    expect(names).toContain("loads_shipper_awaiting_payment_idx");
    expect(names).not.toContain("loads_shipper_idx");
  });

  describe("concurrent use (committed rows of a new shipper each)", () => {
    /**
     * `second` starts while `first` holds its writes uncommitted, must wait on a lock, and only then
     * `first` commits. Returns the error of `second`, if any.
     */
    async function race(
      first: (tx: Database) => Promise<unknown>,
      second: (tx: Database) => Promise<unknown>,
    ): Promise<unknown> {
      const connections = postgres(resolveTestDatabaseUrl(), { max: 2, onnotice: () => {} });
      const raceDb: Database = drizzle(connections, { schema, casing: "snake_case" });
      try {
        const written = deferred();
        const finish = deferred();
        const firstDone = raceDb.transaction(async (tx) => {
          await first(tx);
          written.resolve();
          await finish.promise;
        });
        await written.promise;
        const pid = deferred<number>();
        const outcome = raceDb
          .transaction(async (tx) => {
            const [row] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
            pid.resolve(Number(row?.pid));
            await second(tx);
          })
          .then(
            () => undefined,
            (error: unknown) => error,
          );
        const secondPid = await pid.promise;
        await vi.waitFor(
          async () => {
            const [row] = await db.execute<{ waiting: string | null }>(
              sql`select wait_event_type as waiting from pg_stat_activity where pid = ${secondPid}`,
            );
            expect(row?.waiting).toBe("Lock");
          },
          { timeout: 5000, interval: 20 },
        );
        finish.resolve();
        await firstDone;
        return await outcome;
      } finally {
        await connections.end();
      }
    }

    /** A committed cancelled load, and the entry that grants its credit (not yet written). */
    async function pendingGrant(shipperId: string): Promise<Entry> {
      const loadId = await insertPaidLoad(db, { shipperId, status: "closed" });
      return entry(loadId, "cancelled", PRICE, { shipperId });
    }

    it("spends a balance once when two loads use it at the same time", async () => {
      const shipperId = await newShipper();
      await insertCreditEntry(db, await pendingGrant(shipperId));
      const use = (tx: Database) => applyCredit(tx, PRICE, shipperId);
      expect(await race(use, use)).toMatchObject({
        cause: { constraint_name: "shipper_credit_balances_non_negative" },
      });
      expect(await balanceOf(db, shipperId)).toBe(0);
    });

    it("adds two first credits of a shipper without a balance row", async () => {
      const shipperId = await newShipper();
      const [first, second] = [await pendingGrant(shipperId), await pendingGrant(shipperId)];
      const outcome = await race(
        (tx) => insertCreditEntry(tx, first),
        (tx) => insertCreditEntry(tx, second),
      );
      expect(outcome).toBeUndefined();
      expect(await balanceOf(db, shipperId)).toBe(2 * PRICE);
    });

    it("lets a use wait for the first credit still being written", async () => {
      const shipperId = await newShipper();
      const grant = await pendingGrant(shipperId);
      const outcome = await race(
        (tx) => insertCreditEntry(tx, grant),
        (tx) => applyCredit(tx, PRICE, shipperId),
      );
      expect(outcome).toBeUndefined();
      expect(await balanceOf(db, shipperId)).toBe(0);
      expect(await findCreditBalanceMismatches(db)).toEqual([]);
    });
  });

  afterAll(async () => {
    expect(await findCreditBalanceMismatches(db)).toEqual([]);
  });
});

describe("device info (part 17)", () => {
  const INSTALLATION_ID = "11111111-1111-4111-8111-111111111111";

  it("AC-17.1 validates user_devices and keeps one row per account and installation", async () => {
    await inRollback(async (tx) => {
      const device = (changes: Partial<typeof schema.userDevices.$inferInsert> = {}) => ({
        userId: DRIVER,
        installationId: INSTALLATION_ID,
        platform: "ios" as const,
        appVersion: "1.2.3",
        osVersion: "17.4",
        ...changes,
      });
      await tx.insert(schema.userDevices).values(device());
      await expectViolation(tx, "user_devices_user_installation_unique", (sp) =>
        sp.insert(schema.userDevices).values(device()),
      );
      await expectViolation(tx, "user_devices_platform_valid", (sp) =>
        sp
          .insert(schema.userDevices)
          .values(device({ userId: SHIPPER, platform: "windows" as never })),
      );
      await expectViolation(tx, "user_devices_app_version_format", (sp) =>
        sp
          .insert(schema.userDevices)
          .values(device({ userId: SHIPPER, appVersion: "bad version" })),
      );
      await expectViolation(tx, "user_devices_os_version_format", (sp) =>
        sp
          .insert(schema.userDevices)
          .values(device({ userId: SHIPPER, osVersion: "x".repeat(33) })),
      );
      await expectViolation(tx, "user_devices_seen_order", (sp) =>
        sp.insert(schema.userDevices).values(
          device({
            userId: SHIPPER,
            firstSeenAt: new Date(),
            lastSeenAt: new Date(Date.now() - 3_600_000),
          }),
        ),
      );
      // The same installation can belong to another account; null optional fields are valid.
      await tx
        .insert(schema.userDevices)
        .values(device({ userId: SHIPPER, platform: null, appVersion: null, osVersion: null }));
      await deleteAccount(tx, DRIVER);
      await expectViolation(tx, "user_devices_user_active", (sp) =>
        sp.insert(schema.userDevices).values(device({ installationId: randomUUID() })),
      );
    });
  });

  it("AC-17.2 accepts repeated banned installations and keeps them append-only", async () => {
    await inRollback(async (tx) => {
      await tx
        .insert(schema.bannedInstallations)
        .values({ installationId: INSTALLATION_ID, sourceUserId: DRIVER });
      // A later account ban re-bans the same installation: no unique index on installation_id.
      await tx
        .insert(schema.bannedInstallations)
        .values({ installationId: INSTALLATION_ID, sourceUserId: SHIPPER });
      await expectViolation(tx, "banned_installations_append_only", (sp) =>
        sp
          .update(schema.bannedInstallations)
          .set({ sourceUserId: SHIPPER })
          .where(eq(schema.bannedInstallations.installationId, INSTALLATION_ID)),
      );
      await expectViolation(tx, "banned_installations_append_only", (sp) =>
        sp
          .delete(schema.bannedInstallations)
          .where(eq(schema.bannedInstallations.installationId, INSTALLATION_ID)),
      );
      await expectViolation(tx, "banned_installations_no_truncate", (sp) =>
        sp.execute(sql`truncate banned_installations cascade`),
      );
    });
  });

  it("AC-17.2 validates installation ban lifts and keeps them append-only", async () => {
    await inRollback(async (tx) => {
      const [admin] = await tx
        .insert(schema.admins)
        .values({
          email: `device-admin-${randomUUID()}@example.com`,
          passwordHash: "hash",
          role: "superadmin",
        })
        .returning({ id: schema.admins.id });
      if (!admin) throw new Error("admin insert returned no row");
      const lift = (reason: string) => ({
        installationId: INSTALLATION_ID,
        liftedBy: admin.id,
        reason,
      });
      await expectViolation(tx, "installation_ban_lifts_reason_length", (sp) =>
        sp.insert(schema.installationBanLifts).values(lift("")),
      );
      await expectViolation(tx, "installation_ban_lifts_reason_length", (sp) =>
        sp.insert(schema.installationBanLifts).values(lift("x".repeat(501))),
      );
      await tx.insert(schema.installationBanLifts).values(lift("Engano confirmado"));
      await expectViolation(tx, "installation_ban_lifts_append_only", (sp) =>
        sp
          .update(schema.installationBanLifts)
          .set({ reason: "changed" })
          .where(eq(schema.installationBanLifts.installationId, INSTALLATION_ID)),
      );
      await expectViolation(tx, "installation_ban_lifts_append_only", (sp) =>
        sp
          .delete(schema.installationBanLifts)
          .where(eq(schema.installationBanLifts.installationId, INSTALLATION_ID)),
      );
      await expectViolation(tx, "installation_ban_lifts_no_truncate", (sp) =>
        sp.execute(sql`truncate installation_ban_lifts cascade`),
      );
    });
  });
});

describe("bans and fraud flags (part 09)", () => {
  const HASH = "b".repeat(64);

  it("accepts a ban only with a 1..500 character reason (users_ban_complete, users_ban_reason_length)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "users_ban_complete", (sp) =>
        sp.update(schema.users).set({ bannedAt: sql`now()` }).where(eq(schema.users.id, DRIVER)),
      );
      await expectViolation(tx, "users_ban_complete", (sp) =>
        sp.update(schema.users).set({ banReason: "fraud" }).where(eq(schema.users.id, DRIVER)),
      );
      await expectViolation(tx, "users_ban_reason_length", (sp) =>
        sp
          .update(schema.users)
          .set({ bannedAt: sql`now()`, banReason: "" })
          .where(eq(schema.users.id, DRIVER)),
      );
      await expectViolation(tx, "users_ban_reason_length", (sp) =>
        sp
          .update(schema.users)
          .set({ bannedAt: sql`now()`, banReason: "x".repeat(501) })
          .where(eq(schema.users.id, DRIVER)),
      );
      await tx
        .update(schema.users)
        .set({ bannedAt: sql`now()`, banReason: "x".repeat(500) })
        .where(eq(schema.users.id, DRIVER));
    });
  });

  it("refuses clearing or changing a ban once set (users_ban_immutable)", async () => {
    await inRollback(async (tx) => {
      await tx
        .update(schema.users)
        .set({ bannedAt: sql`now()`, banReason: "fraud" })
        .where(eq(schema.users.id, DRIVER));
      for (const changes of [
        { bannedAt: null, banReason: null },
        { banReason: "other" },
        { bannedAt: sql`now() - interval '1 day'` },
      ]) {
        await expectViolation(tx, "users_ban_immutable", (sp) =>
          sp.update(schema.users).set(changes).where(eq(schema.users.id, DRIVER)),
        );
      }
    });
  });

  it("validates and freezes banned CPF hashes (banned_cpfs)", async () => {
    await inRollback(async (tx) => {
      await expectViolation(tx, "banned_cpfs_hash_format", (sp) =>
        sp.insert(schema.bannedCpfs).values({ cpfHash: "B".repeat(64), sourceUserId: DRIVER }),
      );
      await expectViolation(tx, "banned_cpfs_hash_format", (sp) =>
        sp.insert(schema.bannedCpfs).values({ cpfHash: "b".repeat(63), sourceUserId: DRIVER }),
      );
      await tx.insert(schema.bannedCpfs).values({ cpfHash: HASH, sourceUserId: DRIVER });
      await expectViolation(tx, "banned_cpfs_cpf_hash_unique", (sp) =>
        sp.insert(schema.bannedCpfs).values({ cpfHash: HASH, sourceUserId: SHIPPER }),
      );
      await expectViolation(tx, "banned_cpfs_append_only", (sp) =>
        sp
          .update(schema.bannedCpfs)
          .set({ sourceUserId: SHIPPER })
          .where(eq(schema.bannedCpfs.cpfHash, HASH)),
      );
      await expectViolation(tx, "banned_cpfs_append_only", (sp) =>
        sp.delete(schema.bannedCpfs).where(eq(schema.bannedCpfs.cpfHash, HASH)),
      );
      await expectViolation(tx, "banned_cpfs_no_truncate", (sp) =>
        sp.execute(sql`truncate banned_cpfs cascade`),
      );
    });
  });

  it("accepts each fraud flag kind and validates its shape and dedupe key (fraud_flags)", async () => {
    await inRollback(async (tx) => {
      const loadId = await insertLoad(tx, validLoad("closed"));
      const valid = (kind: string, index: number, changes: Record<string, unknown> = {}) =>
        ({
          kind,
          dedupeKey: `signal-${index}`,
          loadId: ["mocked_location", "fast_receipt", "short_trip"].includes(kind) ? loadId : null,
          userId: DRIVER,
          otherUserId: kind === "repeated_pair" ? SHIPPER : null,
          ...changes,
        }) as typeof schema.fraudFlags.$inferInsert;
      const kinds = [
        "mocked_location",
        "fast_receipt",
        "short_trip",
        "repeated_pair",
        "many_releases",
        "shared_device",
      ];
      for (const [index, kind] of kinds.entries()) {
        await tx.insert(schema.fraudFlags).values(valid(kind, index));
      }
      await expectViolation(tx, "fraud_flags_kind_valid", (sp) =>
        sp.insert(schema.fraudFlags).values(valid("unknown", 10)),
      );
      await expectViolation(tx, "fraud_flags_load_matches_kind", (sp) =>
        sp.insert(schema.fraudFlags).values(valid("mocked_location", 11, { loadId: null })),
      );
      await expectViolation(tx, "fraud_flags_other_user_matches_kind", (sp) =>
        sp.insert(schema.fraudFlags).values(valid("repeated_pair", 12, { otherUserId: null })),
      );
      await expectViolation(tx, "fraud_flags_dedupe_key_length", (sp) =>
        sp.insert(schema.fraudFlags).values(valid("many_releases", 13, { dedupeKey: "" })),
      );
      await expectViolation(tx, "fraud_flags_dedupe_key_unique", (sp) =>
        sp.insert(schema.fraudFlags).values(valid("many_releases", 14, { dedupeKey: "signal-0" })),
      );
      const [stored] = await tx
        .select({ id: schema.fraudFlags.id })
        .from(schema.fraudFlags)
        .where(eq(schema.fraudFlags.dedupeKey, "signal-0"));
      if (!stored) throw new Error("insert returned no row");
      await expectViolation(tx, "fraud_flags_append_only", (sp) =>
        sp
          .update(schema.fraudFlags)
          .set({ details: { changed: 1 } })
          .where(eq(schema.fraudFlags.id, stored.id)),
      );
      await expectViolation(tx, "fraud_flags_append_only", (sp) =>
        sp.delete(schema.fraudFlags).where(eq(schema.fraudFlags.id, stored.id)),
      );
      await expectViolation(tx, "fraud_flags_no_truncate", (sp) =>
        sp.execute(sql`truncate fraud_flags cascade`),
      );
    });
  });
});
