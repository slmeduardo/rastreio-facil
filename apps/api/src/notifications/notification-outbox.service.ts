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
export const NOTIFICATION_MAX_ROWS_PER_DRAIN = 200;
/**
 * Above the SMTP worst case (connection up to 10 s + response up to 20 s, part 15), so the outbox
 * never gives up on a message the connection pool may still deliver.
 */
export const NOTIFICATION_SEND_TIMEOUT_MS = 45_000;
export const NOTIFICATION_MAX_ATTEMPTS = 5;
export const NOTIFICATION_RETENTION_DAYS = 30;
export const NOTIFICATION_REWARD_SCAN_DAYS = 8;

type OutboxStatus = typeof notificationOutbox.$inferSelect.status;
type DrainOutcome = "empty" | "handled" | "failed";

const OUTBOX_SEND_STATUSES: readonly OutboxStatus[] = ["sent", "failed"];
/** Transactional/security emails sent even when the recipient turned notifications off. */
const ALWAYS_SENT_KINDS: ReadonlySet<typeof notificationOutbox.$inferSelect.kind> = new Set([
  "reward_held",
  "reward_released",
  "reward_forfeited",
]);

/** Sends one message, rejecting if the transport does not settle within `timeoutMs`. */
async function sendWithTimeout(send: () => Promise<void>, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      send(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error("notification send timed out"));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

/**
 * Transactional e-mail outbox (part 08): sends due `pending` rows every 30 s, enqueues
 * `reward_available` when a reward's safety period ends (hourly) and removes sent/failed rows after
 * 30 days (daily).
 *
 * Delivery is at-least-once: each row is locked with `FOR UPDATE ... SKIP LOCKED` in its own
 * transaction and marked in the same transaction as the send, so two workers never send the same
 * row while both are alive; only a process dying between the transport accepting the message and
 * the commit can resend it. One drain handles at most 200 rows, so a backlog cannot pin a cycle.
 * Recipients who disabled notifications, were deleted or banned get no e-mail: the row becomes
 * `failed` with `attempts` unchanged (0 when skipped before any send), which distinguishes it from
 * a delivery that failed after retries. The same skip applies to `address_edited` rows whose load
 * no longer has that driver (released before the drain).
 */
@Injectable()
export class NotificationOutboxService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(NotificationOutboxService.name);
  private readonly appUrl: string;
  private readonly supportEmail: string | undefined;
  private readonly outboxTask: PeriodicTask;
  private readonly rewardsTask: PeriodicTask;
  private readonly retentionTask: PeriodicTask;
  /** How long one `mailer.send` may take before it counts as a failed attempt. */
  sendTimeoutMs = NOTIFICATION_SEND_TIMEOUT_MS;
  /** Once shutdown starts, the current drain stops after the row in progress. */
  private stopping = false;

  constructor(
    private readonly database: DatabaseService,
    private readonly mailer: Mailer,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get("APP_URL", { infer: true });
    this.supportEmail = config.get("SUPPORT_EMAIL", { infer: true });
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
    // A slow SMTP server must not hold the API up: the first drain starts without being awaited.
    await this.outboxTask.start({ awaitFirstRun: false });
    await this.rewardsTask.start();
    await this.retentionTask.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    await this.outboxTask.stop();
    await this.rewardsTask.stop();
    await this.retentionTask.stop();
  }

  /**
   * Sends due pending notifications, one transaction per row, stopping when none is due, after 200
   * rows in this drain, after the first transport failure (the rest wait for the next cycle) or
   * once shutdown was requested.
   */
  async drain(): Promise<void> {
    for (let handled = 0; handled < NOTIFICATION_MAX_ROWS_PER_DRAIN; handled++) {
      if (this.stopping) return;
      if ((await this.drainOne()) !== "handled") return;
    }
  }

  /** Locks one due row, sends it and marks it in the same transaction. */
  private async drainOne(): Promise<DrainOutcome> {
    return this.database.db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          id: notificationOutbox.id,
          userId: notificationOutbox.userId,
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
          driverId: loads.driverId,
          rewardAvailableAt: sql<Date | string | null>`case
            when ${driverWalletEntries.id} is not null then
              wallet_entry_available_at(${driverWalletEntries.loadId}, ${driverWalletEntries.availableAt})
          end`,
          driverMessage: sql<string | null>`(
            select mr."driver_message"
            from "reward_hold_decisions" d
            join "money_requests" mr on mr."id" = d."money_request_id"
            where d."load_id" = ${notificationOutbox.loadId}
          )`,
        })
        .from(notificationOutbox)
        .innerJoin(users, eq(users.id, notificationOutbox.userId))
        .leftJoin(loads, eq(loads.id, notificationOutbox.loadId))
        .leftJoin(
          driverWalletEntries,
          and(
            eq(driverWalletEntries.loadId, notificationOutbox.loadId),
            eq(driverWalletEntries.kind, "reward"),
          ),
        )
        .where(
          and(
            eq(notificationOutbox.status, "pending"),
            lte(notificationOutbox.nextAttemptAt, sql`now()`),
          ),
        )
        .orderBy(asc(notificationOutbox.createdAt), asc(notificationOutbox.id))
        .limit(1)
        .for("update", { of: notificationOutbox, skipLocked: true });

      if (!row) {
        return "empty";
      }

      // `reward_held`, `reward_released` and `reward_forfeited` are sent even with the preference
      // off, like security mail (parts 27 and 28).
      const followsPreference = !ALWAYS_SENT_KINDS.has(row.kind);
      if (
        row.deletedAt !== null ||
        row.bannedAt !== null ||
        (followsPreference && !row.notifyByEmail) ||
        row.loadId === null ||
        row.pickupAddress === null ||
        row.dropoffAddress === null ||
        (row.kind === "address_edited" && row.driverId !== row.userId)
      ) {
        await tx
          .update(notificationOutbox)
          .set({ status: "failed" })
          .where(eq(notificationOutbox.id, row.id));
        return "handled";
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
        {
          supportEmail: this.supportEmail,
          rewardAvailableAt: row.rewardAvailableAt,
          driverMessage: row.driverMessage,
        },
      );
      try {
        await sendWithTimeout(() => this.mailer.send(message), this.sendTimeoutMs);
        await tx
          .update(notificationOutbox)
          .set({ status: "sent", sentAt: sql`now()` })
          .where(eq(notificationOutbox.id, row.id));
        return "handled";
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

      return "failed";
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
        and wallet_entry_available_at(w."load_id", w."available_at") <= now()
        and wallet_entry_available_at(w."load_id", w."available_at")
          >= now() - make_interval(days => ${NOTIFICATION_REWARD_SCAN_DAYS})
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
