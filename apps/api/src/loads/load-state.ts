import { and, eq, sql } from "drizzle-orm";
import type { DbExecutor } from "../db/database.service.js";
import { loads } from "../db/schema.js";

/** `awaiting_payment → paid`, for both ways of paying (Pix and credit). */
export async function markLoadPaid(tx: DbExecutor, loadId: string): Promise<void> {
  const rows = await tx
    .update(loads)
    .set({ status: "paid", paidAt: sql`now()` })
    .where(and(eq(loads.id, loadId), eq(loads.status, "awaiting_payment")))
    .returning({ id: loads.id });
  if (rows.length === 0) throw new Error("load is not awaiting payment");
}

/** `awaiting_payment → payment_expired`. Returns the load, or undefined if it was not waiting. */
export async function markLoadPaymentExpired(tx: DbExecutor, loadId: string) {
  const [load] = await tx
    .update(loads)
    .set({ status: "payment_expired" })
    .where(and(eq(loads.id, loadId), eq(loads.status, "awaiting_payment")))
    .returning({
      id: loads.id,
      shipperId: loads.shipperId,
      creditAppliedCents: loads.creditAppliedCents,
    });
  return load;
}
