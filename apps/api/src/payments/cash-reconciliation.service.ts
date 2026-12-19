import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { desc, sql } from "drizzle-orm";
import { PeriodicTask } from "../common/periodic-task.js";
import { describeError } from "../common/safe-exception.filter.js";
import type { Env } from "../config/env.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { cashReconciliations } from "../db/schema.js";
import { Mailer } from "../mail/mailer.js";
import { cashReconciliationMail } from "./cash-reconciliation.mail.js";
import { findCreditBalanceMismatches } from "./credit-reconciliation.js";
import { PixProvider } from "./pix-provider.js";

const RECONCILE_EVERY_MS = 24 * 60 * 60_000;

export type CashReconciliation = typeof cashReconciliations.$inferSelect;

type PartTotals = {
  shipper_credits: string;
  active_rewards: string;
  driver_balances: string;
  withdrawals_in_flight: string;
  reserve_fund: string;
};

/**
 * Daily cash reconciliation (rule 11; plan 09) and the withdrawal pause it controls.
 *
 * What the platform owes is the sum of five liabilities:
 * - shipper credit balances (stored balance, which must equal its ledger);
 * - the reward (`driver_reward_cents`) of every load still in `paid`, `linked` or `tracking`;
 * - every driver wallet entry (pending plus available, not yet withdrawn; a withdrawal debits it);
 * - withdrawals still `processing` (already debited from the wallet, not yet paid by the provider);
 * - the reserve fund entries.
 * Shortfall is `max(0, owed - provider.balanceCents())`; the platform keeps its own margin in the
 * provider account, so a healthy balance normally exceeds what is owed. A credit ledger mismatch
 * also makes the row not ok. While the latest row is not ok, new withdrawals get `503
 * withdrawals_paused`; the next ok row lets them through again.
 */
@Injectable()
export class CashReconciliationService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(CashReconciliationService.name);
  private readonly supportEmail: string | undefined;
  private readonly reconcile = new PeriodicTask(
    async () => {
      await this.run();
    },
    RECONCILE_EVERY_MS,
    new Logger(CashReconciliationService.name),
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly provider: PixProvider,
    private readonly mailer: Mailer,
    config: ConfigService<Env, true>,
  ) {
    this.supportEmail = config.get("SUPPORT_EMAIL", { infer: true });
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.reconcile.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.reconcile.stop();
  }

  /** Reads every part in one repeatable-read snapshot, writes the row and alerts support if not ok. */
  async run(): Promise<CashReconciliation> {
    const row = await this.database.db.transaction(
      async (tx) => {
        const rows = await tx.execute<PartTotals>(sql`
          select
            coalesce((
              select sum("balance_cents") from "shipper_credit_balances"
            ), 0)::bigint as shipper_credits,
            coalesce((
              select sum("driver_reward_cents") from "loads"
              where "status" in ('paid', 'linked', 'tracking')
            ), 0)::bigint as active_rewards,
            coalesce((
              select sum("amount_cents") from "driver_wallet_entries"
            ), 0)::bigint as driver_balances,
            coalesce((
              select sum("amount_cents") from "withdrawals"
              where "status" = 'processing'
            ), 0)::bigint as withdrawals_in_flight,
            coalesce((
              select sum("amount_cents") from "reserve_fund_entries"
            ), 0)::bigint as reserve_fund
        `);
        const totals = rows[0];
        const shipperCreditsCents = Number(totals?.shipper_credits ?? 0);
        const activeRewardsCents = Number(totals?.active_rewards ?? 0);
        const driverBalancesCents = Number(totals?.driver_balances ?? 0);
        const withdrawalsInFlightCents = Number(totals?.withdrawals_in_flight ?? 0);
        const reserveFundCents = Number(totals?.reserve_fund ?? 0);
        const creditMismatches = (await findCreditBalanceMismatches(tx)).length;
        const providerBalanceCents = await this.provider.balanceCents();
        const owed =
          shipperCreditsCents +
          activeRewardsCents +
          driverBalancesCents +
          withdrawalsInFlightCents +
          reserveFundCents;
        const shortfallCents = Math.max(owed - providerBalanceCents, 0);
        const ok = shortfallCents === 0 && creditMismatches === 0;
        const [inserted] = await tx
          .insert(cashReconciliations)
          .values({
            providerBalanceCents,
            shipperCreditsCents,
            activeRewardsCents,
            driverBalancesCents,
            withdrawalsInFlightCents,
            reserveFundCents,
            creditMismatches,
            shortfallCents,
            ok,
          })
          .returning();
        if (!inserted) throw new Error("insert returned no row");
        return inserted;
      },
      { isolationLevel: "repeatable read" },
    );

    this.logger.log(
      `cash reconciliation ok=${row.ok} shortfall_cents=${row.shortfallCents} credit_mismatches=${row.creditMismatches}`,
    );
    if (!row.ok) {
      this.logger.error(
        `cash reconciliation not ok: shortfall_cents=${row.shortfallCents} credit_mismatches=${row.creditMismatches}`,
      );
      await this.notifySupport(row);
    }
    return row;
  }

  /** True when the newest reconciliation exists and is not ok (withdrawals pause). */
  async withdrawalsPaused(executor: DbExecutor = this.database.db): Promise<boolean> {
    const [latest] = await executor
      .select({ ok: cashReconciliations.ok })
      .from(cashReconciliations)
      .orderBy(desc(cashReconciliations.ranAt), desc(cashReconciliations.id))
      .limit(1);
    return latest !== undefined && !latest.ok;
  }

  private async notifySupport(row: CashReconciliation): Promise<void> {
    if (this.supportEmail === undefined) return;
    try {
      await this.mailer.send(cashReconciliationMail(this.supportEmail, row));
    } catch (error: unknown) {
      this.logger.error(`cash reconciliation mail failed\n${describeError(error)}`);
    }
  }
}
