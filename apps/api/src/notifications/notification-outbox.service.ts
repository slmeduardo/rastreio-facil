import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { and, asc, eq, inArray, lt, lte, sql } from "drizzle-orm";
import { PeriodicTask } from "../common/periodic-task.js";
import { describeError } from "../common/safe-exception.filter.js";
import type { Env } from "../config/env.js";
import { DatabaseService } from "../db/database.service.js";
import { driverWalletEntries, loads, notificationOutbox, users } from "../db/schema.js";
import { Mailer } from "../mail/mailer.js";
import { notificationMail } from "./notification-texts.js";

export const NOTIFICATION_DRAIN_EVERY_MS = 30_000;
export const NOTIFICATION_REWARD_SCAN_EVERY_MS = 60 * 60_000;
export const NOTIFICATION_RETENTION_EVERY_MS = 24 * 60 * 60_000;
export const NOTIFICATION_BATCH_SIZE = 50;
export const NOTIFICATION_MAX_ATTEMPTS = 5;
export const NOTIFICATION_RETENTION_DAYS = 30;
export const NOTIFICATION_REWARD_SCAN_DAYS = 8;

type OutboxStatus = typeof notificationOutbox.$inferSelect.status;

const OUTBOX_SEND_STATUSES: readonly OutboxStatus[] = ["sent", "failed"];

/**
 * Transactional e-mail outbox (part 08): sends due `pending` rows every 30 s, enqueues
 * `reward_available` when a reward's safety period ends (hourly) and removes sent/failed rows after
 * 30 days (daily).
 *
 * Delivery is at-least-once: a row is locked with `FOR UPDATE SKIP LOCKED` and marked in the same
 * transaction as the send, so two workers never send the same row while both are alive; only a
 * process dying between the transport accepting the message and the commit can resend it.
 * Recipients who disabled notifications, were deleted or banned get no e-mail: the row becomes
 * `failed` with `attempts` unchanged (0 when skipped before any send), which distinguishes it from
 * a delivery that failed after retries.
 */
@Injectable()
export class NotificationOutboxService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(NotificationOutboxService.name);
  private readonly appUrl: string;
  private readonly outboxTask: PeriodicTask;
  private readonly rewardsTask: PeriodicTask;
  private readonly retentionTask: PeriodicTask;

  constructor(
    private readonly database: DatabaseService,
    private readonly mailer: Mailer,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get("APP_URL", { infer: true });
    this.outboxTask = new PeriodicTask(
      () => this.drain(),
      NOTIFICATION_DRAIN_EVERY_MS,
      this.logger,
    );
    this.rewardsTask = new PeriodicTask(
      () => this.scanAvailableRewards(),
      NOTIFICATION_REWARD_SCAN_EVERY_MS,
      this.logger,
    );
    this.retentionTask = new PeriodicTask(
      () => this.purgeOld(),
      NOTIFICATION_RETENTION_EVERY_MS,
      this.logger,
    );
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.outboxTask.start();
    await this.rewardsTask.start();
    await this.retentionTask.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.outboxTask.stop();
    await this.rewardsTask.stop();
    await this.retentionTask.stop();
  }

  /** Sends every due pending notification in batches of 50, each batch in one transaction. */
  async drain(): Promise<void> {
    let more: boolean;
    do {
      const handled = await this.drainBatch();
      more = handled === NOTIFICATION_BATCH_SIZE;
    } while (more);
  }

  private async drainBatch(): Promise<number> {
    return this.database.db.transaction(async (tx) => {
      const due = await tx
        .select({
          id: notificationOutbox.id,
          kind: notificationOutbox.kind,
          attempts: notificationOutbox.attempts,
          email: users.email,
          deletedAt: users.deletedAt,
          bannedAt: users.bannedAt,
          notifyByEmail: users.notifyByEmail,
          loadId: loads.id,
          loadName: loads.name,
          pickupAddress: loads.pickupAddress,
          dropoffAddress: loads.dropoffAddress,
        })
        .from(notificationOutbox)
        .innerJoin(users, eq(users.id, notificationOutbox.userId))
        .leftJoin(loads, eq(loads.id, notificationOutbox.loadId))
        .where(
          and(
            eq(notificationOutbox.status, "pending"),
            lte(notificationOutbox.nextAttemptAt, sql`now()`),
          ),
        )
        .orderBy(asc(notificationOutbox.createdAt), asc(notificationOutbox.id))
        .limit(NOTIFICATION_BATCH_SIZE)
        .for("update", { of: notificationOutbox, skipLocked: true });

      for (const row of due) {
        if (
          row.deletedAt !== null ||
          row.bannedAt !== null ||
          !row.notifyByEmail ||
          row.loadId === null ||
          row.pickupAddress === null ||
          row.dropoffAddress === null
        ) {
          await tx
            .update(notificationOutbox)
            .set({ status: "failed" })
            .where(eq(notificationOutbox.id, row.id));
          continue;
        }

        const message = notificationMail(
          row.email,
          row.kind,
          {
            name: row.loadName,
            pickupAddress: row.pickupAddress,
            dropoffAddress: row.dropoffAddress,
          },
          this.appUrl,
        );
        try {
          await this.mailer.send(message);
          await tx
            .update(notificationOutbox)
            .set({ status: "sent", sentAt: sql`now()` })
            .where(eq(notificationOutbox.id, row.id));
        } catch (error: unknown) {
          const attempts = row.attempts + 1;
          if (attempts >= NOTIFICATION_MAX_ATTEMPTS) {
            await tx
              .update(notificationOutbox)
              .set({ status: "failed", attempts })
              .where(eq(notificationOutbox.id, row.id));
            this.logger.error(`notification delivery failed\n${describeError(error)}`);
          } else {
            // Exponential backoff: 2, 4, 8 and 16 minutes after the 1st to 4th failures.
            await tx
              .update(notificationOutbox)
              .set({
                attempts,
                nextAttemptAt: sql`now() + make_interval(mins => ${2 ** attempts})`,
              })
              .where(eq(notificationOutbox.id, row.id));
          }
        }
      }

      return due.length;
    });
  }

  /**
   * Enqueues `reward_available` for rewards whose safety period ended recently (last 8 days, so an
   * hourly run never misses one) and for drivers not deleted. The dedupe key is per load and driver,
   * so running it twice creates nothing new.
   */
  async scanAvailableRewards(): Promise<void> {
    await this.database.db.execute(sql`
      insert into ${notificationOutbox} ("user_id", "kind", "load_id", "dedupe_key")
      select
        w."driver_id",
        'reward_available',
        w."load_id",
        'reward_available:' || w."load_id"::text || ':' || w."driver_id"::text
      from ${driverWalletEntries} w
      join ${users} u on u."id" = w."driver_id"
      where w."kind" = 'reward'
        and w."load_id" is not null
        and w."available_at" <= now()
        and w."available_at" >= now() - make_interval(days => ${NOTIFICATION_REWARD_SCAN_DAYS})
        and u."deleted_at" is null
      on conflict ("dedupe_key") do nothing
    `);
  }

  /** Deletes sent and failed rows older than 30 days. */
  async purgeOld(): Promise<void> {
    await this.database.db
      .delete(notificationOutbox)
      .where(
        and(
          inArray(notificationOutbox.status, [...OUTBOX_SEND_STATUSES]),
          lt(
            notificationOutbox.createdAt,
            sql`now() - make_interval(days => ${NOTIFICATION_RETENTION_DAYS})`,
          ),
        ),
      );
  }
}
