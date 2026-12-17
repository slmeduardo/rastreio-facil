import { randomBytes, randomUUID } from "node:crypto";
import { CODE_ALPHABET, RULES, userRoleSchema } from "@rastreio/shared";
import { eq, type SQL, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, describe, expect, it, vi } from "vitest";
import { ACCOUNT_DELETION_INVENTORY } from "../auth/account-deletion.inventory.js";
import { EMAIL_TOKEN_TTL_MINUTES, THROTTLE_RULES } from "../auth/auth.constants.js";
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

  it("still allows a DELETE of a deleted row nothing points to (purge of plan 0022)", async () => {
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
      "tracking: completed with another driver",
      validLoad("tracking"),
      { status: "closed", outcome: "completed", closedAt: CLOSED_AT, driverId: OTHER_DRIVER },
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
      await updateLoad(tx, loadId, { status: "closed", outcome: "completed", closedAt: CLOSED_AT });

      const [load] = await tx.select().from(schema.loads).where(eq(schema.loads.id, loadId));
      expect(load).toMatchObject({ outcome: "completed", driverId: OTHER_DRIVER, driverSwaps: 1 });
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
});

describe("load codes", () => {
  it.each<[string, Partial<LoadCode>]>([
    ["active without use", { status: "active" }],
    ["used with use", { status: "used", usedAt: USED_AT, usedBy: DRIVER }],
    ["revoked without use", { status: "revoked" }],
    ["revoked with use", { status: "revoked", usedAt: USED_AT, usedBy: DRIVER }],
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
