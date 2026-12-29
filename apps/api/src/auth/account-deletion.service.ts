import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  ACCOUNT_DELETION_BLOCKING_STATUSES,
  type AccountDeletionBlockingStatus,
  type AccountDeletionRequest,
  type ApiError,
  type AuthUser,
} from "@rastreio/shared";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { describeError } from "../common/safe-exception.filter.js";
import type { Env } from "../config/env.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { emailTokens, loads, sessions, userDevices, users } from "../db/schema.js";
import { Mailer } from "../mail/mailer.js";
import { sendInBackground } from "../mail/send-in-background.js";
import { DriverWalletService } from "../payments/driver-wallet.service.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";
import { accountDeletionMail } from "./account-deletion.mail.js";
import { ACTIVE_LOAD_STATUSES_BY_ROLE, type ThrottleScope } from "./auth.constants.js";
import { verifyPassword } from "./password.js";
import { refundOnCapacity } from "./refund-on-capacity.js";
import { ThrottleService } from "./throttle.service.js";
import type { ThrottleSubject } from "./throttle-key.js";

/** What keeps an account from being deleted: an active load or withdrawal, a wallet balance, or credit not given up. */
export type AccountDeletionBlocker =
  | Extract<ApiError, { code: "active_load" | "balance_not_acknowledged" | "wallet_balance" }>
  | { code: "withdrawal_pending" };

/**
 * Cleared after the commit, with the email read under the lock: every counter keyed by the email
 * (contract of plans 0004 and 0005). Rows keyed by IP have no email and expire on their own.
 */
const EMAIL_SCOPES = [
  "login_email",
  "login_email_ip",
  "reset_request_email",
  "verify_request_email",
  "delete_account_email",
  "link_code_email",
  "tracking_points_email",
  "wallet_password_email",
  "export_account_email",
] as const satisfies readonly ThrottleScope[];

function isBlockingStatus(status: string): status is AccountDeletionBlockingStatus {
  return (ACCOUNT_DELETION_BLOCKING_STATUSES as readonly string[]).includes(status);
}

function unauthorized(): UnauthorizedException {
  const body: ApiError = { code: "unauthorized" };
  return new UnauthorizedException(body);
}

/** `403`, not `401`: the app keeps the session of whoever mistyped the password. */
function invalidCredentials(): ForbiddenException {
  const body: ApiError = { code: "invalid_credentials" };
  return new ForbiddenException(body);
}

/**
 * Pseudonymizes the row (decision 2): `deleted-<id>@invalid`, a hash that never matches, no name,
 * no verification or password change dates, and `deleted_at`. `users_deleted_anonymized` refuses
 * the UPDATE if any of them is forgotten. Returns `deleted_at`. The caller deletes `email_tokens`
 * and then `sessions` in the same transaction, before this.
 */
async function anonymizeUser(executor: DbExecutor, userId: string): Promise<Date> {
  const [row] = await executor
    .update(users)
    .set({
      name: null,
      email: sql`'deleted-' || ${users.id}::text || '@invalid'`,
      passwordHash: "!",
      emailVerifiedAt: null,
      passwordChangedAt: null,
      deletedAt: sql`now()`,
    })
    .where(and(eq(users.id, userId), isNull(users.deletedAt)))
    .returning({ deletedAt: users.deletedAt });
  if (!row?.deletedAt) throw new Error("account not found or already deleted");
  return row.deletedAt;
}

export interface EraseLockedDeps {
  credit: Pick<ShipperCreditService, "forfeitOnAccountDeletion">;
  wallet: Pick<DriverWalletService, "closeOnAccountDeletion">;
  /** Lets the HTTP path keep its public `anonymize` method (and its tests) in the shared order. */
  anonymize?: (executor: DbExecutor, userId: string) => Promise<Date>;
}

/**
 * The single erase step of account deletion and of the backup-restore replay (part 18): gives up
 * shipper credit and driver wallet balances, deletes `email_tokens`, `sessions` and `user_devices`,
 * and anonymizes the row. The caller holds the `users` row lock (`FOR UPDATE`) and the transaction.
 * Before the anonymization: the database refuses entries of a deleted account.
 */
export async function eraseAccountLocked(
  executor: DbExecutor,
  userId: string,
  deps: EraseLockedDeps,
): Promise<Date> {
  await deps.credit.forfeitOnAccountDeletion(executor, userId);
  await deps.wallet.closeOnAccountDeletion(executor, userId);
  await executor.delete(emailTokens).where(eq(emailTokens.userId, userId));
  await executor.delete(sessions).where(eq(sessions.userId, userId));
  await executor.delete(userDevices).where(eq(userDevices.userId, userId));
  return (deps.anonymize ?? anonymizeUser)(executor, userId);
}

/**
 * The first thing that keeps the account from being deleted, or null: an active load (decision 7:
 * as shipper, any of `ACTIVE_LOAD_STATUSES_BY_ROLE.shipper`; as driver, `linked` or `tracking`), a
 * withdrawal in flight, or a driver wallet balance (part 27). Runs inside the deletion's
 * transaction, after the `users` row is locked. The money plans (0025, 0030) append their blockers
 * here (decision 8), except the credit acknowledgement, which is checked by the HTTP path only.
 */
export async function findDeletionBlocker(
  executor: DbExecutor,
  user: Pick<AuthUser, "id">,
  wallet: Pick<
    DriverWalletService,
    "hasProcessingWithdrawal" | "total" | "available" | "releasesAt"
  >,
): Promise<AccountDeletionBlocker | null> {
  const [load] = await executor
    .select({ status: loads.status })
    .from(loads)
    .where(
      or(
        and(
          eq(loads.shipperId, user.id),
          inArray(loads.status, [...ACTIVE_LOAD_STATUSES_BY_ROLE.shipper]),
        ),
        and(
          eq(loads.driverId, user.id),
          inArray(loads.status, [...ACTIVE_LOAD_STATUSES_BY_ROLE.driver]),
        ),
      ),
    )
    .orderBy(asc(loads.createdAt))
    .limit(1);
  if (!load) {
    if (await wallet.hasProcessingWithdrawal(executor, user.id)) {
      return { code: "withdrawal_pending" };
    }
    const total = await wallet.total(executor, user.id);
    if (total > 0) {
      const availableCents = await wallet.available(executor, user.id);
      const pendingCents = Math.max(total - availableCents, 0);
      const releasesAt = pendingCents > 0 ? await wallet.releasesAt(executor, user.id) : null;
      return {
        code: "wallet_balance",
        availableCents,
        pendingCents,
        releasesAt,
      };
    }
    return null;
  }
  if (!isBlockingStatus(load.status)) throw new Error("unexpected load status");
  return { code: "active_load", loadStatus: load.status };
}

type Outcome =
  | { kind: "gone" }
  | { kind: "password_changed" }
  | { kind: "blocked"; blocker: AccountDeletionBlocker }
  | { kind: "deleted"; email: string; deletedAt: Date };

/**
 * Account deletion (section 3; plan 0008). The row of `users` stays, pseudonymized, because loads,
 * acceptances of the terms and (later) financial records point to it; everything else of the account
 * is deleted. `delete` is the HTTP path. The backup restoration replay uses the shared
 * `findDeletionBlocker` and `eraseAccountLocked` functions directly, not this service.
 * `anonymize` and `findBlocker` stay public for the support panel, the money plans and the tests
 * (whoever calls them from the panel records the audit, rule 12).
 */
@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);
  private readonly supportEmail: string | undefined;

  constructor(
    private readonly database: DatabaseService,
    private readonly throttle: ThrottleService,
    private readonly mailer: Mailer,
    private readonly credit: ShipperCreditService,
    private readonly wallet: DriverWalletService,
    config: ConfigService<Env, true>,
  ) {
    this.supportEmail = config.get("SUPPORT_EMAIL", { infer: true });
  }

  /**
   * Decision 3, in this order:
   * 1. one `delete_account_email` attempt (keyed by the session's email) before any hash: `429`
   *    computes nothing;
   * 2. the current hash, read outside the transaction (no row: deleted by another request → `401`);
   * 3. `verifyPassword`; a `503` gives the attempt back, a wrong password keeps it → `403`;
   * 4. one transaction, `users` locked first (the lock order of every other flow): the row again
   *    `FOR UPDATE` (gone → `401`; another hash → the password changed meanwhile → `403`), the
   *    blocker (→ `409`, clearing the attempts: the password was right), then `email_tokens`,
   *    `sessions` (all of them, this one included) and the anonymization;
   * 5. after the commit, best effort (a failure is only logged, the answer stays `204`): the log line
   *    `account deleted <uuid>`, the email counters cleared and the notice sent to the old address,
   *    both with the email read under the lock.
   */
  async delete(
    user: AuthUser,
    { password, acknowledgeBalanceLoss }: AccountDeletionRequest,
    ip: string,
  ): Promise<void> {
    const subject: ThrottleSubject = { email: user.email, ip };
    await this.throttle.hit("delete_account_email", subject);

    const [current] = await this.database.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.id, user.id), isNull(users.deletedAt)))
      .limit(1);
    if (!current) throw unauthorized();
    const valid = await refundOnCapacity(this.throttle, ["delete_account_email"], subject, () =>
      verifyPassword(password, current.passwordHash),
    );
    if (!valid) throw invalidCredentials();

    const outcome = await this.database.db.transaction(async (tx): Promise<Outcome> => {
      const [locked] = await tx
        .select({ id: users.id, email: users.email, passwordHash: users.passwordHash })
        .from(users)
        .where(and(eq(users.id, user.id), isNull(users.deletedAt)))
        .for("update");
      if (!locked) return { kind: "gone" };
      if (locked.passwordHash !== current.passwordHash) return { kind: "password_changed" };
      const blocker = await this.findBlocker(tx, user);
      // Nothing was written yet: ending the transaction only releases the lock.
      if (blocker) return { kind: "blocked", blocker };
      // The wallet balance is never given up (part 27): it blocks in findBlocker above. Only the
      // shipper credit still needs the acknowledgement.
      const balanceCents = await this.credit.balance(tx, user.id);
      if (balanceCents > 0 && !acknowledgeBalanceLoss) {
        return { kind: "blocked", blocker: { code: "balance_not_acknowledged", balanceCents } };
      }
      const deletedAt = await this.eraseLocked(tx, user.id);
      return { kind: "deleted", email: locked.email, deletedAt };
    });

    switch (outcome.kind) {
      case "gone":
        throw unauthorized();
      case "password_changed":
        throw invalidCredentials();
      case "blocked":
        await this.bestEffort(() => this.throttle.clear("delete_account_email", subject));
        throw new ConflictException(outcome.blocker);
      case "deleted":
        return this.afterCommit(user.id, { email: outcome.email, ip }, outcome.deletedAt);
    }
  }

  /**
   * The erase step of the HTTP deletion, delegating to the shared `eraseAccountLocked`. The
   * caller holds the `users` row lock (`FOR UPDATE`) and the transaction.
   */
  async eraseLocked(executor: DbExecutor, userId: string): Promise<Date> {
    return eraseAccountLocked(executor, userId, {
      credit: this.credit,
      wallet: this.wallet,
      anonymize: (tx, id) => this.anonymize(tx, id),
    });
  }

  /**
   * The first thing that keeps the account from being deleted, or null. Runs inside the deletion's
   * transaction, after the `users` row is locked. The money plans (0025, 0030) append their blockers
   * in `findDeletionBlocker` (decision 8).
   */
  async findBlocker(
    executor: DbExecutor,
    user: Pick<AuthUser, "id">,
  ): Promise<AccountDeletionBlocker | null> {
    return findDeletionBlocker(executor, user, this.wallet);
  }

  /**
   * Pseudonymizes the row (decision 2): `deleted-<id>@invalid`, a hash that never matches, no
   * name, no verification or password change dates, and `deleted_at`. `users_deleted_anonymized`
   * refuses the UPDATE if any of them is forgotten. Returns `deleted_at`. The caller deletes
   * `email_tokens` and then `sessions` in the same transaction, before this.
   */
  async anonymize(executor: DbExecutor, userId: string): Promise<Date> {
    return anonymizeUser(executor, userId);
  }

  /** Step 5: best effort, never throws. `subject.email` is the email read under the lock. */
  private async afterCommit(
    userId: string,
    subject: ThrottleSubject,
    deletedAt: Date,
  ): Promise<void> {
    // Only the uuid, which alone identifies nobody: the durable record that the request was served,
    // replayed by the backup restoration runbook (decision 11).
    this.logger.log(`account deleted ${userId}`);
    for (const scope of EMAIL_SCOPES) {
      await this.bestEffort(() => this.throttle.clear(scope, subject));
    }
    sendInBackground(
      this.mailer,
      accountDeletionMail(subject.email, deletedAt, this.supportEmail),
      this.logger,
      "account deletion mail failed",
    );
  }

  /** A failure is logged with `describeError` only (never the email) and the answer goes on. */
  private async bestEffort(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error: unknown) {
      this.logger.error(describeError(error));
    }
  }
}
