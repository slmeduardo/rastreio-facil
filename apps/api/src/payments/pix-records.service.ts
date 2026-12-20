import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { pixChargeReversals, pixCharges, pixPayments, pixWebhookEvents } from "../db/schema.js";
import { PixProvider, type PixReversal } from "./pix-provider.js";

/** [A CONFIRMAR] Must be longer than the redelivery window of the real provider. */
export const PIX_WEBHOOK_EVENT_RETENTION_DAYS = 30;
const PURGE_EVERY_MS = 60 * 60 * 1000;

export type PixPaymentDisposition = typeof pixPayments.$inferSelect.disposition;

/** The only code that writes the webhook events, the received payments and the reversals. */
@Injectable()
export class PixRecordsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly purge = new PeriodicTask(
    () => this.purgeEvents(),
    PURGE_EVERY_MS,
    new Logger(PixRecordsService.name),
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly provider: PixProvider,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.purge.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.purge.stop();
  }

  /** False when the event was already applied. Rolled back with `tx` if applying it fails. */
  async claimEvent(tx: DbExecutor, eventId: string): Promise<boolean> {
    const rows = await tx
      .insert(pixWebhookEvents)
      .values({ provider: this.provider.name, eventId })
      .onConflictDoNothing()
      .returning({ eventId: pixWebhookEvents.eventId });
    return rows.length > 0;
  }

  /** False when this `endToEndId` is already recorded. */
  async addPayment(tx: DbExecutor, payment: typeof pixPayments.$inferInsert): Promise<boolean> {
    const rows = await tx
      .insert(pixPayments)
      .values(payment)
      .onConflictDoNothing({ target: pixPayments.endToEndId })
      .returning({ id: pixPayments.id });
    return rows.length > 0;
  }

  /** Returns the ones not recorded before. */
  async addReversals(
    tx: DbExecutor,
    chargeId: string,
    reversals: PixReversal[],
  ): Promise<PixReversal[]> {
    const added: PixReversal[] = [];
    for (const { endToEndId, amountCents, reason } of reversals) {
      const rows = await tx
        .insert(pixChargeReversals)
        .values({ chargeId, endToEndId, amountCents, reason, origin: "webhook" })
        .onConflictDoNothing({ target: pixChargeReversals.endToEndId })
        .returning({ id: pixChargeReversals.id });
      if (rows.length > 0) added.push({ endToEndId, amountCents, reason });
    }
    return added;
  }

  /**
   * Whether the load's own Pix went back: any MED, or refunds above what was paid in excess
   * (duplicate, late or wrong-amount payments, which support gives back). Locks the charge, so a
   * webhook recording a reversal at the same time is waited for.
   */
  async wasReturned(tx: DbExecutor, loadId: string): Promise<boolean> {
    const [charge] = await tx
      .select({ id: pixCharges.id })
      .from(pixCharges)
      .where(eq(pixCharges.loadId, loadId))
      .for("share");
    if (!charge) return false;
    const [reversals] = await tx
      .select({
        med: sql<number>`count(*) filter (where ${pixChargeReversals.reason} = 'med')`.mapWith(
          Number,
        ),
        refundedCents:
          sql<number>`coalesce(sum(${pixChargeReversals.amountCents}) filter (where ${pixChargeReversals.reason} <> 'med'), 0)`.mapWith(
            Number,
          ),
      })
      .from(pixChargeReversals)
      .where(eq(pixChargeReversals.chargeId, charge.id));
    if (!reversals || (reversals.med === 0 && reversals.refundedCents === 0)) return false;
    if (reversals.med > 0) return true;
    const [extra] = await tx
      .select({
        cents: sql<number>`coalesce(sum(${pixPayments.amountCents}), 0)`.mapWith(Number),
      })
      .from(pixPayments)
      .where(and(eq(pixPayments.chargeId, charge.id), ne(pixPayments.disposition, "applied")));
    return reversals.refundedCents > (extra?.cents ?? 0);
  }

  /**
   * The same rule as `wasReturned` for many loads at once, in a fixed number of queries (the
   * shipper's list). Loads without a charge or without reversals are `false`.
   */
  async returnedByLoad(
    executor: DbExecutor,
    loadIds: readonly string[],
  ): Promise<Map<string, boolean>> {
    const result = new Map<string, boolean>(loadIds.map((loadId) => [loadId, false]));
    if (loadIds.length === 0) return result;
    const charges = await executor
      .select({ id: pixCharges.id, loadId: pixCharges.loadId })
      .from(pixCharges)
      .where(inArray(pixCharges.loadId, [...loadIds]));
    if (charges.length === 0) return result;

    const chargeIds = charges.map(({ id }) => id);
    const reversalRows = await executor
      .select({
        chargeId: pixChargeReversals.chargeId,
        med: sql<number>`count(*) filter (where ${pixChargeReversals.reason} = 'med')`.mapWith(
          Number,
        ),
        refundedCents:
          sql<number>`coalesce(sum(${pixChargeReversals.amountCents}) filter (where ${pixChargeReversals.reason} <> 'med'), 0)`.mapWith(
            Number,
          ),
      })
      .from(pixChargeReversals)
      .where(inArray(pixChargeReversals.chargeId, chargeIds))
      .groupBy(pixChargeReversals.chargeId);
    const reversalByCharge = new Map(reversalRows.map((row) => [row.chargeId, row]));
    const extraRows = await executor
      .select({
        chargeId: pixPayments.chargeId,
        cents: sql<number>`coalesce(sum(${pixPayments.amountCents}), 0)`.mapWith(Number),
      })
      .from(pixPayments)
      .where(and(inArray(pixPayments.chargeId, chargeIds), ne(pixPayments.disposition, "applied")))
      .groupBy(pixPayments.chargeId);
    const extraByCharge = new Map(extraRows.map((row) => [row.chargeId, row.cents]));

    for (const { id, loadId } of charges) {
      const reversals = reversalByCharge.get(id);
      if (!reversals || (reversals.med === 0 && reversals.refundedCents === 0)) continue;
      const returned = reversals.med > 0 || reversals.refundedCents > (extraByCharge.get(id) ?? 0);
      result.set(loadId, returned);
    }
    return result;
  }

  async purgeEvents(): Promise<void> {
    await this.database.db
      .delete(pixWebhookEvents)
      .where(
        sql`${pixWebhookEvents.receivedAt} < now() - make_interval(days => ${PIX_WEBHOOK_EVENT_RETENTION_DAYS})`,
      );
  }
}
