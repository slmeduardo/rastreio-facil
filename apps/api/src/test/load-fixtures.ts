import { randomUUID } from "node:crypto";
import { RULES } from "@rastreio/shared";
import { eq, type SQL, sql } from "drizzle-orm";
import type { Database } from "../db/database.service.js";
import { loads, pixCharges, shipperCreditEntries } from "../db/schema.js";

/**
 * Test-only: never import from production code. Writes states that no route reaches yet, straight in
 * the tables and in the order the database guards require.
 */

type LoadStatus = typeof loads.$inferSelect.status;

export interface LoadFixture {
  shipperId: string;
  /** Required by `linked` and `tracking`; optional for `closed` (completed with it, cancelled without). */
  driverId?: string;
  status: LoadStatus;
}

/** Any column of an insert, as a value or as SQL (deadlines use the database clock). */
type Values<T> = { [K in keyof T]?: T[K] | SQL };

export type PixChargeValues = Values<typeof pixCharges.$inferInsert>;
export type CreditEntryValues = Values<typeof shipperCreditEntries.$inferInsert> &
  Pick<typeof shipperCreditEntries.$inferInsert, "shipperId" | "kind" | "amountCents">;

/**
 * An issued (`pending`) charge for the whole price, with no fee and 30 minutes to pay; `values`
 * overrides any column. The load must be `awaiting_payment`.
 */
export async function insertPixCharge(
  db: Database,
  loadId: string,
  values: PixChargeValues = {},
): Promise<string> {
  const [row] = await db
    .insert(pixCharges)
    .values({
      loadId,
      provider: "fake",
      providerChargeId: `fake-${randomUUID()}`,
      copyPasteCode: "SIMULATED",
      baseCents: RULES.LOAD_PRICE_CENTS,
      feeCents: 0,
      totalCents: RULES.LOAD_PRICE_CENTS,
      status: "pending",
      expiresAt: sql`now() + make_interval(mins => ${RULES.PIX_VALID_MINUTES})`,
      ...values,
    })
    .returning({ id: pixCharges.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

/** One ledger entry; the database updates the balance. */
export async function insertCreditEntry(db: Database, values: CreditEntryValues): Promise<string> {
  const [row] = await db
    .insert(shipperCreditEntries)
    .values(values)
    .returning({ id: shipperCreditEntries.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

/**
 * A load in `status` with the smallest set of columns its checks accept and a consistent payment,
 * in one transaction and by the real path: awaiting payment, then its Pix charge, then the charge
 * and the load move on. Returns its id.
 */
export async function insertLoad(
  db: Database,
  { shipperId, driverId, status }: LoadFixture,
): Promise<string> {
  const paid = status !== "awaiting_payment" && status !== "payment_expired";
  const withDriver =
    status === "linked" || status === "tracking" || (status === "closed" && !!driverId);
  if (withDriver && driverId === undefined) throw new Error(`a ${status} load needs a driver`);
  const tracked = status === "tracking" || (status === "closed" && withDriver);
  const closed = status === "closed";
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(loads)
      .values({
        shipperId,
        createRequestId: randomUUID(),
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
    if (!row) throw new Error("insert returned no row");
    const chargeId = await insertPixCharge(tx, row.id);
    if (status === "awaiting_payment") return row.id;

    await tx
      .update(pixCharges)
      .set(
        paid ? { status: "paid", paidAt: sql`now() - interval '2 hours'` } : { status: "expired" },
      )
      .where(eq(pixCharges.id, chargeId));
    const completed = closed && tracked;
    await tx
      .update(loads)
      .set({
        // A completed load comes from tracking, closed by someone (migration 0031).
        status: completed ? "tracking" : status,
        driverId: withDriver ? driverId : null,
        outcome: closed && !completed ? "cancelled" : null,
        paidAt: paid ? sql`now() - interval '2 hours'` : null,
        trackingStartedAt: tracked ? sql`now() - interval '1 hour'` : null,
        closedAt: closed && !completed ? sql`now()` : null,
      })
      .where(eq(loads.id, row.id));
    if (completed) {
      await tx
        .update(loads)
        .set({
          status: "closed",
          outcome: "completed",
          closedAt: sql`date_trunc('milliseconds', now())`,
          closedBy: "shipper",
          coveragePercent: 100,
        })
        .where(eq(loads.id, row.id));
    }
    return row.id;
  });
}
