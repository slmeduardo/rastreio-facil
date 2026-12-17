import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { sql } from "drizzle-orm";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { pixChargeReversals, pixPayments, pixWebhookEvents } from "../db/schema.js";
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

  async purgeEvents(): Promise<void> {
    await this.database.db
      .delete(pixWebhookEvents)
      .where(
        sql`${pixWebhookEvents.receivedAt} < now() - make_interval(days => ${PIX_WEBHOOK_EVENT_RETENTION_DAYS})`,
      );
  }
}
