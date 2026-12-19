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
  pending_credit: string;
  driver_balances: string;
  withdrawals_in_flight: string;
  reserve_fund: string;
};

type LiabilityPartTotals = {
  shipperCreditsCents: number;
  activeRewardsCents: number;
  pendingCreditCents: number;
  driverBalancesCents: number;
  withdrawalsInFlightCents: number;
  reserveFundCents: number;
  creditMismatches: number;
};

type BalanceSnapshot = {
  snapshot: LiabilityPartTotals;
  before: number;
  after: number;
  stable: boolean;
};

const MAX_BALANCE_ATTEMPTS = 3;

/**
 * Daily cash reconciliation (rule 11; plan 09) and the withdrawal pause it controls.
 *
 * What the platform owes is the sum of six liabilities:
 * - shipper credit balances (stored balance, which must equal its ledger);
 * - the reward (`driver_reward_cents`) of every load still in `paid`, `linked` or `tracking`;
 * - the credit applied (`credit_applied_cents`) to loads still in `awaiting_payment`: already
 *   debited from the shipper balance and not yet received by Pix, so still owed to the shipper;
 * - every driver wallet entry (pending plus available, not yet withdrawn; a withdrawal debits it);
 * - withdrawals still `processing` (already debited from the wallet, not yet paid by the provider);
 * - the reserve fund entries.
 * Shortfall is `max(0, owed - provider.balanceCents())`; the platform keeps its own margin in the
 * provider account, so a healthy balance normally exceeds what is owed. A credit ledger mismatch
 * also makes the row not ok. While the latest row is not ok, new withdrawals get `503
 * withdrawals_paused`; the next ok row lets them through again.
 *
 * The provider balance is read before and after the snapshot transaction; if the two reads differ
 * the whole computation is retried (up to 3 attempts), so the snapshot and the balance describe the
 * same moment. If it is still unstable after the last attempt, the latest values are recorded and
 * a shortfall is only marked when both reads confirm it (owed exceeds both balances); otherwise the
 * shortfall is recorded as 0 rather than pausing withdrawals on an unconfirmed read.
 */
@Injectable()
export class CashReconciliationService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(CashReconciliationService.name);
  private readonly supportEmail: string | undefined;
  private readonly reconcile = new PeriodicTask(
    async () => {
      try {
        await this.run();
      } catch (error: unknown) {
        // At boot or on a scheduled run, a provider failure records nothing and keeps the last
        // row (and so the withdrawal pause state) instead of bringing the API down.
        new Logger(CashReconciliationService.name).error(
          `cash reconciliation failed; no row recorded\n${describeError(error)}`,
        );
      }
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
    const { snapshot, before, after, stable } = await this.computeSnapshot();
    const owed =
      snapshot.shipperCreditsCents +
      snapshot.activeRewardsCents +
      snapshot.pendingCreditCents +
      snapshot.driverBalancesCents +
      snapshot.withdrawalsInFlightCents +
      snapshot.reserveFundCents;
    const confirmed = stable || (owed > before && owed > after);
    const shortfallCents = confirmed ? Math.max(owed - after, 0) : 0;
    const ok = shortfallCents === 0 && snapshot.creditMismatches === 0;
    const [row] = await this.database.db
      .insert(cashReconciliations)
      .values({
        providerBalanceCents: after,
        shipperCreditsCents: snapshot.shipperCreditsCents,
        activeRewardsCents: snapshot.activeRewardsCents,
        pendingCreditCents: snapshot.pendingCreditCents,
        driverBalancesCents: snapshot.driverBalancesCents,
        withdrawalsInFlightCents: snapshot.withdrawalsInFlightCents,
        reserveFundCents: snapshot.reserveFundCents,
        creditMismatches: snapshot.creditMismatches,
        shortfallCents,
        ok,
      })
      .returning();
    if (!row) throw new Error("insert returned no row");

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

  /**
   * Reads the provider balance, the liability snapshot (one repeatable-read transaction) and the
   * balance again, retrying whole attempts until both reads agree (max 3 attempts).
   */
  private async computeSnapshot(): Promise<BalanceSnapshot> {
    let attempt = 0;
    for (;;) {
      attempt += 1;
      const before = await this.provider.balanceCents();
      const snapshot = await this.readSnapshot();
      const after = await this.provider.balanceCents();
      if (before === after || attempt >= MAX_BALANCE_ATTEMPTS) {
        return { snapshot, before, after, stable: before === after };
      }
    }
  }

  /** Every liability part and the credit mismatch count, in one repeatable-read transaction. */
  private readSnapshot(): Promise<LiabilityPartTotals> {
    return this.database.db.transaction(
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
              select sum("credit_applied_cents") from "loads"
              where "status" = 'awaiting_payment'
            ), 0)::bigint as pending_credit,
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
        const creditMismatches = (await findCreditBalanceMismatches(tx)).length;
        return {
          shipperCreditsCents: Number(totals?.shipper_credits ?? 0),
          activeRewardsCents: Number(totals?.active_rewards ?? 0),
          pendingCreditCents: Number(totals?.pending_credit ?? 0),
          driverBalancesCents: Number(totals?.driver_balances ?? 0),
          withdrawalsInFlightCents: Number(totals?.withdrawals_in_flight ?? 0),
          reserveFundCents: Number(totals?.reserve_fund ?? 0),
          creditMismatches,
        };
      },
      { isolationLevel: "repeatable read" },
    );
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
