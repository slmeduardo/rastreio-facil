import {
  BadRequestException,
  type BeforeApplicationShutdown,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  type OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  type ApiError,
  type AuthUser,
  type PixKeyType,
  RULES,
  type setPixKeyRequestSchema,
  type Wallet,
  type WithdrawalRequest,
} from "@rastreio/shared";
import { and, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { z } from "zod";
import { BanService } from "../auth/ban.service.js";
import { verifyPassword } from "../auth/password.js";
import { refundOnCapacity } from "../auth/refund-on-capacity.js";
import { ThrottleService } from "../auth/throttle.service.js";
import { isCheckViolation, isUniqueViolation } from "../common/db-errors.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { describeError } from "../common/safe-exception.filter.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import {
  driverPayoutProfiles,
  driverWalletEntries,
  loads,
  rewardHolds,
  users,
  withdrawals,
} from "../db/schema.js";
import { CashReconciliationService } from "../payments/cash-reconciliation.service.js";
import { DriverWalletService } from "../payments/driver-wallet.service.js";
import { PayoutProvider } from "../payments/payout-provider.js";
import { maskCpf, maskPixKey } from "./mask.js";

const SETTLE_EVERY_MS = 60_000;
const HISTORY_LIMIT = 50;

type PixKeyInput = z.output<typeof setPixKeyRequestSchema>;
type ConflictCode =
  | "closing_amount_mismatch"
  | "cpf_banned"
  | "cpf_in_use"
  | "cpf_locked"
  | "email_not_verified"
  | "pix_key_required"
  | "withdrawal_blocked"
  | "withdrawal_pending"
  | "insufficient_balance"
  | "quote_changed";

const iso = (value: Date | string): string =>
  (value instanceof Date ? value : new Date(value)).toISOString();

function conflict(code: ConflictCode): ConflictException {
  const body: ApiError = { code };
  return new ConflictException(body);
}

function invalidField(field: string): BadRequestException {
  const body: ApiError = { code: "invalid_body", fields: [field] };
  return new BadRequestException(body);
}

/**
 * Wallet and withdrawals (sections 4.4 and 4.5). The money invariants (no overdraw, one debit and at
 * most one return per withdrawal, final states) live in the database (drizzle/0022). Every write
 * starts by locking the `users` row, so the writes of one driver take turns. Never log CPF or key.
 */
@Injectable()
export class WalletService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(WalletService.name);
  private readonly retry = new PeriodicTask(
    () => this.settlePending(),
    SETTLE_EVERY_MS,
    this.logger,
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly ledger: DriverWalletService,
    private readonly provider: PayoutProvider,
    private readonly throttle: ThrottleService,
    private readonly reconciliation: CashReconciliationService,
    private readonly bans: BanService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.retry.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.retry.stop();
  }

  async read(driverId: string): Promise<Wallet> {
    const { db } = this.database;
    const [user] = await db
      .select({
        verifiedAt: users.emailVerifiedAt,
        blockedUntil: this.blockedUntil(),
      })
      .from(users)
      .leftJoin(driverPayoutProfiles, eq(driverPayoutProfiles.driverId, users.id))
      .where(eq(users.id, driverId));
    const profile = await this.profile(db, driverId);
    const total = await this.ledger.total(db, driverId);
    const available = await this.ledger.available(db, driverId);
    const [active] = await db
      .select({ cents: loads.driverRewardCents })
      .from(loads)
      .where(and(eq(loads.driverId, driverId), inArray(loads.status, ["linked", "tracking"])));
    const reviewEnd = sql`make_interval(hours => ${RULES.REWARD_REVIEW_HOURS})`;
    const history = await db
      .select({
        entry: driverWalletEntries,
        status: withdrawals.status,
        feeCents: withdrawals.feeCents,
        effectiveAvailableAt: sql<
          Date | string
        >`wallet_entry_available_at(${driverWalletEntries.loadId}, ${driverWalletEntries.availableAt})`,
        heldUntil: sql<Date | string | null>`case
          when ${driverWalletEntries.kind} = 'reward' then (
            select max(${rewardHolds.createdAt}) + ${reviewEnd}
            from ${rewardHolds}
            where ${rewardHolds.loadId} = ${driverWalletEntries.loadId}
            having max(${rewardHolds.createdAt}) + ${reviewEnd} > now()
              and max(${rewardHolds.createdAt}) + ${reviewEnd} > ${driverWalletEntries.availableAt}
          )
        end`,
      })
      .from(driverWalletEntries)
      .leftJoin(withdrawals, eq(withdrawals.id, driverWalletEntries.withdrawalId))
      .where(eq(driverWalletEntries.driverId, driverId))
      .orderBy(desc(driverWalletEntries.createdAt), desc(driverWalletEntries.id))
      .limit(HISTORY_LIMIT);
    return {
      availableCents: available,
      pendingCents: Math.max(total - available, 0),
      expectedCents: active?.cents ?? 0,
      emailVerified: Boolean(user?.verifiedAt),
      payout:
        profile?.pixKey && profile.pixKeyType
          ? {
              cpf: maskCpf(profile.cpf),
              pixKeyType: profile.pixKeyType,
              pixKey: maskPixKey(profile.pixKeyType, profile.pixKey),
            }
          : null,
      blockedUntil: user?.blockedUntil ? new Date(user.blockedUntil).toISOString() : null,
      feeCents: this.provider.payoutFeeCents(available),
      history: history.map(({ entry, status, feeCents, effectiveAvailableAt, heldUntil }) => ({
        id: entry.id,
        kind: entry.kind,
        amountCents: entry.amountCents,
        createdAt: entry.createdAt.toISOString(),
        availableAt: iso(effectiveAvailableAt),
        heldUntil: heldUntil === null ? null : iso(heldUntil),
        withdrawal: status !== null && feeCents !== null ? { status, feeCents } : null,
      })),
    };
  }

  /** Step-up: the password again, with its own attempt limit, before anything is read or written. */
  async setPixKey(user: AuthUser, input: PixKeyInput, ip: string): Promise<void> {
    const subject = { email: user.email, ip };
    await this.throttle.hit("wallet_password_email", subject);
    const [current] = await this.database.db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(and(eq(users.id, user.id), isNull(users.deletedAt)));
    const valid =
      current !== undefined &&
      (await refundOnCapacity(this.throttle, ["wallet_password_email"], subject, () =>
        verifyPassword(input.password, current.passwordHash),
      ));
    if (!valid) {
      const body: ApiError = { code: "invalid_credentials" };
      throw new ForbiddenException(body);
    }

    try {
      await this.database.db.transaction(async (tx) => {
        const locked = await this.lockUser(tx, user.id);
        // The password changed meanwhile.
        if (locked.passwordHash !== current.passwordHash) {
          const body: ApiError = { code: "invalid_credentials" };
          throw new ForbiddenException(body);
        }
        // A payment in flight keeps the key it was sent to.
        if (await this.ledger.hasProcessingWithdrawal(tx, user.id)) {
          throw conflict("withdrawal_pending");
        }
        await this.writeKey(tx, user.id, input);
      });
    } catch (error: unknown) {
      if (isUniqueViolation(error, "driver_payout_profiles_cpf_unique")) {
        throw conflict("cpf_in_use");
      }
      throw error;
    }
    await this.throttle.clear("wallet_password_email", subject);
  }

  private async writeKey(tx: DbExecutor, driverId: string, input: PixKeyInput): Promise<void> {
    const profile = await this.profile(tx, driverId);
    if (profile && input.cpf !== undefined && input.cpf !== profile.cpf) {
      throw conflict("cpf_locked");
    }
    const cpf = profile?.cpf ?? input.cpf;
    if (cpf === undefined) throw invalidField("cpf");
    if (input.pixKeyType === "cpf" && input.pixKey !== cpf) throw invalidField("pixKey");
    const key = { pixKeyType: input.pixKeyType, pixKey: input.pixKey };
    if (await this.bans.isCpfBanned(tx, cpf)) throw conflict("cpf_banned");
    // Asked before writing: a unique violation would put the CPF in the Postgres log. The index
    // still decides a race.
    if (!profile) {
      const [taken] = await tx
        .select({ driverId: driverPayoutProfiles.driverId })
        .from(driverPayoutProfiles)
        .where(and(eq(driverPayoutProfiles.cpf, cpf), isNotNull(driverPayoutProfiles.pixKey)));
      if (taken) throw conflict("cpf_in_use");
    }
    // The database stamps `pix_key_changed_at`, which starts the waiting period.
    if (!profile) {
      await tx.insert(driverPayoutProfiles).values({ driverId, cpf, ...key });
    } else if (profile.pixKey !== key.pixKey || profile.pixKeyType !== key.pixKeyType) {
      await tx
        .update(driverPayoutProfiles)
        .set(key)
        .where(eq(driverPayoutProfiles.driverId, driverId));
    }
  }

  /** Idempotent by `requestId`: repeating it only retries a payment still in flight. */
  async withdraw(driverId: string, request: WithdrawalRequest): Promise<void> {
    let id: string;
    try {
      id = await this.database.db.transaction((tx) => this.insertWithdrawal(tx, driverId, request));
    } catch (error: unknown) {
      // A hold that arrived after the balance check makes the database refuse the debit.
      if (isCheckViolation(error, "driver_wallet_no_overdraw")) {
        throw conflict(
          request.purpose === "account_closing"
            ? "closing_amount_mismatch"
            : "insufficient_balance",
        );
      }
      throw error;
    }
    // After the commit: the debit exists before any money is sent.
    await this.settle(id);
  }

  private async insertWithdrawal(
    tx: DbExecutor,
    driverId: string,
    request: WithdrawalRequest,
  ): Promise<string> {
    const user = await this.lockUser(tx, driverId);
    const [existing] = await tx
      .select({ id: withdrawals.id, amountCents: withdrawals.amountCents })
      .from(withdrawals)
      .where(and(eq(withdrawals.driverId, driverId), eq(withdrawals.requestId, request.requestId)));
    if (existing) {
      if (existing.amountCents !== request.amountCents) throw conflict("quote_changed");
      return existing.id;
    }
    // Read inside this transaction, like the other checks: the latest daily reconciliation
    // pauses only new withdrawals. An empty table (first boot) allows them.
    if (await this.reconciliation.withdrawalsPaused(tx)) {
      const body: ApiError = { code: "withdrawals_paused" };
      throw new ServiceUnavailableException(body);
    }
    if (!user.emailVerifiedAt) throw conflict("email_not_verified");
    const [state] = await tx
      .select({
        pixKey: driverPayoutProfiles.pixKey,
        cpf: driverPayoutProfiles.cpf,
        blockedUntil: this.blockedUntil(),
      })
      .from(users)
      .leftJoin(driverPayoutProfiles, eq(driverPayoutProfiles.driverId, users.id))
      .where(eq(users.id, driverId));
    if (state?.cpf && (await this.bans.isCpfBanned(tx, state.cpf))) {
      throw conflict("cpf_banned");
    }
    if (!state?.pixKey) throw conflict("pix_key_required");
    if (state.blockedUntil) throw conflict("withdrawal_blocked");
    const feeCents = this.provider.payoutFeeCents(request.amountCents);
    if (feeCents !== request.feeCents) throw conflict("quote_changed");
    if (await this.ledger.hasProcessingWithdrawal(tx, driverId)) {
      throw conflict("withdrawal_pending");
    }
    const available = await this.ledger.available(tx, driverId);
    if (request.purpose === "account_closing") {
      const total = await this.ledger.total(tx, driverId);
      if (request.amountCents !== total || request.amountCents !== available) {
        throw conflict("closing_amount_mismatch");
      }
    } else if (available < request.amountCents) {
      throw conflict("insufficient_balance");
    }
    const [row] = await tx
      .insert(withdrawals)
      .values({
        driverId,
        requestId: request.requestId,
        provider: this.provider.name,
        amountCents: request.amountCents,
        feeCents,
      })
      .returning({ id: withdrawals.id });
    if (!row) throw new Error("insert returned no row");
    return row.id;
  }

  /** Retries payments whose outcome is unknown. */
  async settlePending(): Promise<void> {
    const rows = await this.database.db
      .select({ id: withdrawals.id })
      .from(withdrawals)
      .where(
        and(
          eq(withdrawals.status, "processing"),
          lt(withdrawals.createdAt, sql`now() - interval '1 minute'`),
        ),
      )
      .limit(100);
    for (const { id } of rows) await this.settle(id);
  }

  /** Sends one `processing` withdrawal. An unknown outcome leaves it as it is: no refund. */
  async settle(withdrawalId: string): Promise<void> {
    const { db } = this.database;
    const [row] = await db
      .select({
        amountCents: withdrawals.amountCents,
        feeCents: withdrawals.feeCents,
        cpf: driverPayoutProfiles.cpf,
        pixKeyType: driverPayoutProfiles.pixKeyType,
        pixKey: driverPayoutProfiles.pixKey,
      })
      .from(withdrawals)
      .innerJoin(driverPayoutProfiles, eq(driverPayoutProfiles.driverId, withdrawals.driverId))
      .where(and(eq(withdrawals.id, withdrawalId), eq(withdrawals.status, "processing")));
    if (!row?.pixKey || !row.pixKeyType) return;
    try {
      const result = await this.provider.send({
        payoutId: withdrawalId,
        amountCents: row.amountCents - row.feeCents,
        pixKeyType: row.pixKeyType satisfies PixKeyType,
        pixKey: row.pixKey,
        holderCpf: row.cpf,
      });
      // `rejected` returns the whole amount to the balance (trigger).
      await db.transaction(async (tx) => {
        const [settled] = await tx
          .update(withdrawals)
          .set({ status: result === "paid" ? "paid" : "failed", settledAt: sql`now()` })
          .where(and(eq(withdrawals.id, withdrawalId), eq(withdrawals.status, "processing")))
          .returning({ driverId: withdrawals.driverId });
        // A driver banned while this payout was in flight: the CPF now received money (part 22).
        if (settled && result === "paid") await this.bans.banCpfIfBanned(tx, settled.driverId);
      });
    } catch (error: unknown) {
      this.logger.error(describeError(error));
    }
  }

  /** End of the waiting period (database clock), or null when there is none. */
  private blockedUntil() {
    const end = sql`greatest(${driverPayoutProfiles.pixKeyChangedAt}, ${users.passwordChangedAt}) + make_interval(hours => ${RULES.WITHDRAWAL_BLOCK_HOURS})`;
    return sql<string | null>`case when ${end} > now() then ${end} end`;
  }

  private async lockUser(tx: DbExecutor, userId: string) {
    const [user] = await tx
      .select({
        passwordHash: users.passwordHash,
        emailVerifiedAt: users.emailVerifiedAt,
        bannedAt: users.bannedAt,
      })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .for("no key update");
    if (!user) {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
    if (user.bannedAt !== null) {
      const body: ApiError = { code: "account_banned" };
      throw new ForbiddenException(body);
    }
    return user;
  }

  private async profile(executor: DbExecutor, driverId: string) {
    const [row] = await executor
      .select()
      .from(driverPayoutProfiles)
      .where(eq(driverPayoutProfiles.driverId, driverId));
    return row;
  }
}
