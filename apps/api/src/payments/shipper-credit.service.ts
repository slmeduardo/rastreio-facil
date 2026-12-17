import { Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import type { DbExecutor } from "../db/database.service.js";
import { shipperCreditBalances, shipperCreditEntries } from "../db/schema.js";

export interface CreditLoad {
  id: string;
  shipperId: string;
  creditAppliedCents: number;
}

/** The only code that writes the credit ledger and reads the balance (section 4.3). */
@Injectable()
export class ShipperCreditService {
  async balance(executor: DbExecutor, shipperId: string): Promise<number> {
    const [row] = await executor
      .select({ balanceCents: shipperCreditBalances.balanceCents })
      .from(shipperCreditBalances)
      .where(eq(shipperCreditBalances.shipperId, shipperId));
    return row?.balanceCents ?? 0;
  }

  /** The load must be `awaiting_payment`. No entry when it used no credit. */
  async applyToLoad(tx: DbExecutor, load: CreditLoad): Promise<void> {
    if (load.creditAppliedCents === 0) return;
    await tx.insert(shipperCreditEntries).values({
      shipperId: load.shipperId,
      loadId: load.id,
      kind: "applied_to_load",
      amountCents: -load.creditAppliedCents,
    });
  }

  /** The load must already be `payment_expired`. */
  async releaseFromLoad(tx: DbExecutor, load: CreditLoad): Promise<void> {
    if (load.creditAppliedCents === 0) return;
    await tx.insert(shipperCreditEntries).values({
      shipperId: load.shipperId,
      loadId: load.id,
      kind: "released_from_load",
      amountCents: load.creditAppliedCents,
    });
  }

  /** The load must already be closed as `cancelled`: its whole price comes back (rule 5.5). */
  async grantForCancelledLoad(
    tx: DbExecutor,
    load: { id: string; shipperId: string; priceCents: number },
  ): Promise<void> {
    await tx.insert(shipperCreditEntries).values({
      shipperId: load.shipperId,
      loadId: load.id,
      kind: "cancelled",
      amountCents: load.priceCents,
    });
  }

  /** The load must already be closed as `code_expired`: its whole price comes back (rule 5.2). */
  async grantForExpiredCode(
    tx: DbExecutor,
    load: { id: string; shipperId: string; priceCents: number },
  ): Promise<void> {
    await tx.insert(shipperCreditEntries).values({
      shipperId: load.shipperId,
      loadId: load.id,
      kind: "code_expired",
      amountCents: load.priceCents,
    });
  }

  /** Records the loss of the whole balance. The caller holds the lock of the `users` row. */
  async forfeitOnAccountDeletion(tx: DbExecutor, shipperId: string): Promise<void> {
    const balanceCents = await this.balance(tx, shipperId);
    if (balanceCents === 0) return;
    await tx.insert(shipperCreditEntries).values({
      shipperId,
      kind: "account_deleted_forfeit",
      amountCents: -balanceCents,
    });
  }
}
