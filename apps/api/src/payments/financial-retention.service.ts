import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { eq, inArray, sql } from "drizzle-orm";
import { BATCH_SIZE, drainInBatches } from "../common/drain-in-batches.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import {
  pixChargeReversals,
  pixCharges,
  pixPayments,
  shipperCreditBalances,
  shipperCreditEntries,
  users,
} from "../db/schema.js";

const PURGE_EVERY_MS = 24 * 60 * 60_000;

/** `financial_retention()` is the database's own period: the guards compare with the same one. */
const cutoff = sql`now() - financial_retention()`;
const finalLoad = sql`('closed', 'payment_expired')`;

/**
 * Deletes the Pix records and the credit ledgers past the financial retention (plan 0019), only the
 * way the database guards allow; they stay on and refuse anything else. The driver wallet and the
 * withdrawals have no deletion path.
 */
@Injectable()
export class FinancialRetentionService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(FinancialRetentionService.name);
  private readonly purge = new PeriodicTask(
    async () => {
      await this.purgeCharges();
      await this.purgeCreditLedgers();
    },
    PURGE_EVERY_MS,
    this.logger,
  );

  constructor(private readonly database: DatabaseService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.purge.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.purge.stop();
  }

  /** A charge leaves with its payments and reversals, and only when all of them are old. */
  async purgeCharges(): Promise<void> {
    let found: number;
    do {
      found = await this.database.db.transaction(async (tx) => {
        const rows = await tx.execute<{ id: string }>(sql`
          select c.id from pix_charges c join loads l on l.id = c.load_id
          where c.status in ('paid', 'expired', 'failed')
            and coalesce(c.paid_at, c.expires_at) < ${cutoff}
            and l.status in ${finalLoad}
            and not exists (
              select 1 from pix_payments p where p.charge_id = c.id and p.created_at >= ${cutoff})
            and not exists (
              select 1 from pix_charge_reversals r
              where r.charge_id = c.id and r.created_at >= ${cutoff})
          limit ${BATCH_SIZE}
          for update of c skip locked
        `);
        const ids = rows.map((row) => row.id);
        if (ids.length === 0) return 0;
        await tx.delete(pixChargeReversals).where(inArray(pixChargeReversals.chargeId, ids));
        await tx.delete(pixPayments).where(inArray(pixPayments.chargeId, ids));
        await tx.delete(pixCharges).where(inArray(pixCharges.id, ids));
        return ids.length;
      });
    } while (found === BATCH_SIZE);
  }

  /** A ledger leaves whole, with a zero balance, no open load and no recent entry. */
  async purgeCreditLedgers(): Promise<void> {
    await drainInBatches(
      () => this.dueLedgers(this.database.db),
      (shipperId) =>
        this.database.db.transaction(async (tx) => {
          // Every new entry of this shipper waits on this lock (deleted accounts included).
          await tx
            .select({ id: users.id })
            .from(users)
            .where(eq(users.id, shipperId))
            .for("no key update");
          if ((await this.dueLedgers(tx, shipperId)).length === 0) return;
          await tx
            .delete(shipperCreditEntries)
            .where(eq(shipperCreditEntries.shipperId, shipperId));
          await tx
            .delete(shipperCreditBalances)
            .where(eq(shipperCreditBalances.shipperId, shipperId));
        }),
      this.logger,
    );
  }

  private async dueLedgers(executor: DbExecutor, shipperId?: string): Promise<string[]> {
    const only = shipperId === undefined ? sql`true` : sql`b.shipper_id = ${shipperId}`;
    const rows = await executor.execute<{ shipper_id: string }>(sql`
      select b.shipper_id from shipper_credit_balances b
      where ${only} and b.balance_cents = 0
        and (select max(e.created_at) from shipper_credit_entries e
             where e.shipper_id = b.shipper_id) < ${cutoff}
        and not exists (
          select 1 from loads l
          where l.shipper_id = b.shipper_id and l.status not in ${finalLoad})
      limit ${BATCH_SIZE}
    `);
    return rows.map((row) => row.shipper_id);
  }
}
