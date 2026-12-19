import { sql } from "drizzle-orm";
import type { DbExecutor } from "../db/database.service.js";

export interface CreditBalanceMismatch {
  shipperId: string;
  balanceCents: number;
  entriesCents: number;
}

/**
 * Shippers whose stored credit balance differs from the sum of their ledger (rule 11, cash
 * reconciliation). Must always be empty.
 */
export async function findCreditBalanceMismatches(
  executor: DbExecutor,
): Promise<CreditBalanceMismatch[]> {
  const rows = await executor.execute<{ shipper_id: string; balance: string; entries: string }>(sql`
    select shipper_id, coalesce(b.balance_cents, 0) as balance, coalesce(e.total, 0) as entries
    from shipper_credit_balances b
    full join (
      select shipper_id, sum(amount_cents) as total from shipper_credit_entries group by shipper_id
    ) e using (shipper_id)
    where coalesce(b.balance_cents, 0) <> coalesce(e.total, 0)
  `);
  return rows.map((row) => ({
    shipperId: row.shipper_id,
    balanceCents: Number(row.balance),
    entriesCents: Number(row.entries),
  }));
}
