import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { RULES } from "@rastreio/shared";
import { and, asc, eq, isNull, lt, sql } from "drizzle-orm";
import { BATCH_SIZE, drainInBatches } from "../common/drain-in-batches.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService } from "../db/database.service.js";
import { deliveryReceipts, loads } from "../db/schema.js";
import { ReceiptStorage } from "./receipt-storage.js";

const PURGE_EVERY_MS = 60 * 60_000;

/**
 * Deletes the receipt photos of loads that ended more than 90 days ago (rule 13), keeping the
 * receipt row (time, place and size) and marking `photo_deleted_at`. The database guard only allows
 * that one mark, after the same 90 days. Never log a position or a storage key.
 */
@Injectable()
export class ReceiptRetentionService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(ReceiptRetentionService.name);
  private readonly purge = new PeriodicTask(
    () => this.purgeExpiredPhotos(),
    PURGE_EVERY_MS,
    this.logger,
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly storage: ReceiptStorage,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.purge.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.purge.stop();
  }

  async purgeExpiredPhotos(): Promise<void> {
    let deleted = 0;
    await drainInBatches(
      () => this.dueReceipts(),
      async ({ loadId, storageKey }) => {
        // Deleting a missing file is not an error: the retry after a partial run is safe.
        await this.storage.delete(storageKey);
        const updated = await this.database.db
          .update(deliveryReceipts)
          .set({ photoDeletedAt: sql`now()` })
          .where(and(eq(deliveryReceipts.loadId, loadId), isNull(deliveryReceipts.photoDeletedAt)))
          .returning({ loadId: deliveryReceipts.loadId });
        if (updated.length > 0) deleted += 1;
      },
      this.logger,
    );
    if (deleted > 0) this.logger.log(`receipt photos deleted: ${deleted}`);
  }

  private dueReceipts() {
    return this.database.db
      .select({ loadId: deliveryReceipts.loadId, storageKey: deliveryReceipts.storageKey })
      .from(deliveryReceipts)
      .innerJoin(loads, eq(loads.id, deliveryReceipts.loadId))
      .where(
        and(
          isNull(deliveryReceipts.photoDeletedAt),
          eq(loads.status, "closed"),
          lt(
            loads.closedAt,
            sql`now() - make_interval(days => ${RULES.RECEIPT_PHOTO_RETENTION_DAYS})`,
          ),
        ),
      )
      .orderBy(asc(loads.closedAt), asc(deliveryReceipts.loadId))
      .limit(BATCH_SIZE);
  }
}
