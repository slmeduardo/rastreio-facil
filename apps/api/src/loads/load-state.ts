import { randomInt } from "node:crypto";
import { CODE_ALPHABET, RULES } from "@rastreio/shared";
import { and, eq, sql } from "drizzle-orm";
import type { DbExecutor } from "../db/database.service.js";
import { loadCodes, loads } from "../db/schema.js";

/** From the CSPRNG, without bias. Never log it. */
function generateLoadCode(): string {
  return Array.from({ length: RULES.CODE_LENGTH }, () =>
    CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length)),
  ).join("");
}

/** `awaiting_payment → paid`, for both ways of paying (Pix and credit), and issues the code. */
export async function markLoadPaid(tx: DbExecutor, loadId: string): Promise<void> {
  const rows = await tx
    .update(loads)
    .set({ status: "paid", paidAt: sql`now()` })
    .where(and(eq(loads.id, loadId), eq(loads.status, "awaiting_payment")))
    .returning({ id: loads.id });
  if (rows.length === 0) throw new Error("load is not awaiting payment");
  await issueLoadCode(tx, loadId);
}

/** The caller holds the load row and has left no other active code. */
export async function issueLoadCode(tx: DbExecutor, loadId: string): Promise<void> {
  await tx.insert(loadCodes).values({
    loadId,
    code: generateLoadCode(),
    expiresAt: sql`now() + make_interval(days => ${RULES.CODE_VALID_DAYS})`,
  });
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
