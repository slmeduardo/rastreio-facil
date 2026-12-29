import {
  BadGatewayException,
  type BeforeApplicationShutdown,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import {
  type ApiError,
  type CreateMoneyRequest,
  type DecideMoneyRequest,
  type MoneyRequest,
  type MoneyRequestListResponse,
  type ReasonRequiredRequest,
  RULES,
} from "@rastreio/shared";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { moneyRequestConflictCode } from "../common/db-errors.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import {
  admins,
  moneyRequests,
  pixChargeReversals,
  pixCharges,
  pixPayments,
} from "../db/schema.js";
import { PixProviderRejectedError } from "../payments/pix-errors.js";
import { PixProvider } from "../payments/pix-provider.js";
import { AdminActionsService } from "./admin-actions.service.js";
import { maskAdminEmail } from "./admin-masking.js";

type MoneyRequestRow = typeof moneyRequests.$inferSelect;

const EXPIRY_EVERY_MS = 24 * 60 * 60_000;
const LIST_LIMIT = 100;

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

/** The provider definitively refused the refund: rolled back and marked `failed`. */
class ProviderRefusedFailure extends Error {}

/** The provider did not answer or failed: rolled back, request stays pending for a retry. */
class ProviderUnavailableFailure extends Error {}

/**
 * Money requests of the support panel (part 28; ADR 0043). Only superadmins use it. The database
 * validates every target, computes amounts, enforces self-approval/the 24 h wait/the 7-day expiry
 * and writes the ledger and notifications when a request transitions to `executed`; this service
 * maps those errors, writes the audit row in the same transaction and, for Pix refunds, records the
 * provider's return. Never log personal data, Pix keys or the driver message.
 */
@Injectable()
export class MoneyRequestsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(MoneyRequestsService.name);
  private readonly expiry = new PeriodicTask(
    async () => {
      await this.expirePending();
    },
    EXPIRY_EVERY_MS,
    this.logger,
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly actions: AdminActionsService,
    private readonly provider: PixProvider,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.expiry.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.expiry.stop();
  }

  /** Creates a pending request after the database validates the target and computes its amount. */
  async create(adminId: string, ip: string, body: CreateMoneyRequest): Promise<MoneyRequest> {
    try {
      const id = await this.database.db.transaction(async (tx) => {
        const [row] = await tx
          .insert(moneyRequests)
          .values(this.insertValues(adminId, body))
          .returning();
        if (!row) throw new Error("insert returned no row");
        await this.actions.recordMutation(tx, {
          adminId,
          ip,
          action: "money_request_create",
          targetType: "money_request",
          targetId: row.id,
          reason: row.reason,
          before: null,
          after: this.snapshot(row),
        });
        return row.id;
      });
      return this.getById(id);
    } catch (error: unknown) {
      this.throwMapped(error);
    }
  }

  /** Pending requests first, then the newest 100; plus the count of active superadmins. */
  async list(): Promise<MoneyRequestListResponse> {
    const db = this.database.db;
    const [rows, superadminRows] = await Promise.all([
      db
        .select()
        .from(moneyRequests)
        .orderBy(
          sql`case when ${moneyRequests.status} = 'pending' then 0 else 1 end`,
          desc(moneyRequests.createdAt),
          desc(moneyRequests.id),
        )
        .limit(LIST_LIMIT),
      db
        .select({ total: count() })
        .from(admins)
        .where(and(eq(admins.role, "superadmin"), isNull(admins.disabledAt))),
    ]);
    const emails = await this.actorEmails(db, rows);
    return {
      requests: rows.map((row) => this.toMoneyRequest(row, emails)),
      superadminCount: superadminRows[0]?.total ?? 0,
    };
  }

  /** Another superadmin approves, which executes the request in the same transaction. */
  approve(
    adminId: string,
    ip: string,
    requestId: string,
    body: DecideMoneyRequest,
  ): Promise<MoneyRequest> {
    const reason = body.reason === undefined ? undefined : this.actions.requireReason(body.reason);
    return this.executeRequest(adminId, ip, requestId, reason);
  }

  /** The author executes after `not_before`; the database enforces the single-admin wait. */
  execute(adminId: string, ip: string, requestId: string): Promise<MoneyRequest> {
    return this.executeRequest(adminId, ip, requestId, undefined);
  }

  /** Another superadmin refuses the request with a mandatory reason. */
  async reject(
    adminId: string,
    ip: string,
    requestId: string,
    body: ReasonRequiredRequest,
  ): Promise<MoneyRequest> {
    const reason = this.actions.requireReason(body.reason);
    try {
      await this.database.db.transaction(async (tx) => {
        const row = await this.lockRequest(tx, requestId);
        const [updated] = await tx
          .update(moneyRequests)
          .set({ status: "rejected", decidedBy: adminId })
          .where(eq(moneyRequests.id, requestId))
          .returning();
        if (!updated) throw new Error("update returned no row");
        await this.actions.recordMutation(tx, {
          adminId,
          ip,
          action: "money_request_reject",
          targetType: "money_request",
          targetId: requestId,
          reason,
          before: this.snapshot(row),
          after: this.snapshot(updated),
        });
      });
      return await this.getById(requestId);
    } catch (error: unknown) {
      this.throwMapped(error);
    }
  }

  /** Any superadmin cancels a pending request with a mandatory reason. */
  async cancel(
    adminId: string,
    ip: string,
    requestId: string,
    body: ReasonRequiredRequest,
  ): Promise<MoneyRequest> {
    const reason = this.actions.requireReason(body.reason);
    try {
      await this.database.db.transaction(async (tx) => {
        const row = await this.lockRequest(tx, requestId);
        const [updated] = await tx
          .update(moneyRequests)
          .set({ status: "cancelled", decidedBy: adminId })
          .where(eq(moneyRequests.id, requestId))
          .returning();
        if (!updated) throw new Error("update returned no row");
        await this.actions.recordMutation(tx, {
          adminId,
          ip,
          action: "money_request_cancel",
          targetType: "money_request",
          targetId: requestId,
          reason,
          before: this.snapshot(row),
          after: this.snapshot(updated),
        });
      });
      return await this.getById(requestId);
    } catch (error: unknown) {
      this.throwMapped(error);
    }
  }

  /**
   * Daily routine: pending requests older than `MONEY_REQUEST_EXPIRY_DAYS` become `expired` with no
   * decider. Idempotent; the database trigger refuses a request that is not old enough. Logs only
   * the count.
   */
  async expirePending(): Promise<number> {
    const db = this.database.db;
    const rows = await db
      .update(moneyRequests)
      .set({ status: "expired" })
      .where(
        and(
          eq(moneyRequests.status, "pending"),
          sql`${moneyRequests.createdAt} < now() - make_interval(days => ${RULES.MONEY_REQUEST_EXPIRY_DAYS})`,
        ),
      )
      .returning({ id: moneyRequests.id });
    if (rows.length > 0) this.logger.log(`money requests expired: ${rows.length}`);
    return rows.length;
  }

  private async executeRequest(
    adminId: string,
    ip: string,
    requestId: string,
    requestedReason: string | undefined,
  ): Promise<MoneyRequest> {
    try {
      const id = await this.database.db.transaction(async (tx) => {
        const row = await this.lockRequest(tx, requestId);
        const [updated] = await tx
          .update(moneyRequests)
          .set({ status: "executed", decidedBy: adminId })
          .where(eq(moneyRequests.id, requestId))
          .returning();
        if (!updated) throw new Error("update returned no row");
        if (updated.kind === "pix_refund" || updated.kind === "credit_refund") {
          const target = await this.refundTarget(tx, updated);
          let returnEndToEndId: string;
          try {
            returnEndToEndId = await this.provider.refundPayment(
              target.paymentEndToEndId,
              updated.amountCents,
              updated.id,
            );
          } catch (error: unknown) {
            if (error instanceof PixProviderRejectedError) throw new ProviderRefusedFailure();
            throw new ProviderUnavailableFailure();
          }
          await tx.insert(pixChargeReversals).values({
            chargeId: target.chargeId,
            endToEndId: returnEndToEndId,
            amountCents: updated.amountCents,
            reason: "refund",
            origin: "support",
            paymentEndToEndId: target.paymentEndToEndId,
            moneyRequestId: updated.id,
          });
        }
        await this.actions.recordMutation(tx, {
          adminId,
          ip,
          action:
            updated.requestedBy === adminId ? "money_request_execute" : "money_request_approve",
          targetType: "money_request",
          targetId: requestId,
          reason: requestedReason ?? row.reason,
          before: this.snapshot(row),
          after: this.snapshot(updated),
        });
        return updated.id;
      });
      return this.getById(id);
    } catch (error: unknown) {
      if (error instanceof ProviderRefusedFailure) {
        await this.markProviderFailed(adminId, ip, requestId, requestedReason);
        const body: ApiError = { code: "provider_unavailable" };
        throw new BadGatewayException(body);
      }
      if (error instanceof ProviderUnavailableFailure) {
        const body: ApiError = { code: "provider_unavailable" };
        throw new BadGatewayException(body);
      }
      this.throwMapped(error);
    }
  }

  /** After the provider refuses a refund, in a new transaction: `failed` plus the audit row. */
  private async markProviderFailed(
    adminId: string,
    ip: string,
    requestId: string,
    requestedReason: string | undefined,
  ): Promise<void> {
    try {
      await this.database.db.transaction(async (tx) => {
        const row = await this.lockRequest(tx, requestId);
        const [updated] = await tx
          .update(moneyRequests)
          .set({ status: "failed", decidedBy: adminId, failureCode: "provider_refused" })
          .where(eq(moneyRequests.id, requestId))
          .returning();
        if (!updated) throw new Error("update returned no row");
        await this.actions.recordMutation(tx, {
          adminId,
          ip,
          action:
            updated.requestedBy === adminId ? "money_request_execute" : "money_request_approve",
          targetType: "money_request",
          targetId: requestId,
          reason: requestedReason ?? row.reason,
          before: this.snapshot(row),
          after: this.snapshot(updated),
        });
      });
    } catch (error: unknown) {
      this.throwMapped(error);
    }
  }

  private async refundTarget(
    tx: DbExecutor,
    row: MoneyRequestRow,
  ): Promise<{ chargeId: string; paymentEndToEndId: string }> {
    if (row.kind === "pix_refund") {
      if (row.paymentEndToEndId === null) throw new Error("pix refund without payment");
      const [payment] = await tx
        .select({ chargeId: pixPayments.chargeId, endToEndId: pixPayments.endToEndId })
        .from(pixPayments)
        .where(eq(pixPayments.endToEndId, row.paymentEndToEndId))
        .limit(1);
      if (!payment) throw new Error("pix refund payment missing");
      return { chargeId: payment.chargeId, paymentEndToEndId: payment.endToEndId };
    }
    if (row.loadId === null) throw new Error("credit refund without load");
    const [payment] = await tx
      .select({ chargeId: pixPayments.chargeId, endToEndId: pixPayments.endToEndId })
      .from(pixPayments)
      .innerJoin(pixCharges, eq(pixCharges.id, pixPayments.chargeId))
      .where(and(eq(pixCharges.loadId, row.loadId), eq(pixPayments.disposition, "applied")))
      .limit(1);
    if (!payment) throw new Error("credit refund applied payment missing");
    return { chargeId: payment.chargeId, paymentEndToEndId: payment.endToEndId };
  }

  private insertValues(
    adminId: string,
    body: CreateMoneyRequest,
  ): typeof moneyRequests.$inferInsert {
    switch (body.kind) {
      case "reward_hold_decision":
        return {
          kind: body.kind,
          reason: body.reason,
          loadId: body.loadId,
          decision: body.decision,
          driverMessage: body.decision === "forfeit" ? (body.driverMessage ?? null) : null,
          requestedBy: adminId,
          amountCents: 0,
        };
      case "pix_refund":
        return {
          kind: body.kind,
          reason: body.reason,
          paymentEndToEndId: body.paymentEndToEndId,
          requestedBy: adminId,
          amountCents: 0,
        };
      case "credit_refund":
        return {
          kind: body.kind,
          reason: body.reason,
          loadId: body.loadId,
          requestedBy: adminId,
          amountCents: 0,
        };
      case "reserve_payout":
        return {
          kind: body.kind,
          reason: body.reason,
          userId: body.userId,
          amountCents: body.amountCents,
          requestedBy: adminId,
        };
      case "outcome_correction":
        return {
          kind: body.kind,
          reason: body.reason,
          loadId: body.loadId,
          requestedBy: adminId,
          amountCents: 0,
        };
    }
  }

  private async lockRequest(tx: DbExecutor, requestId: string): Promise<MoneyRequestRow> {
    const [row] = await tx
      .select()
      .from(moneyRequests)
      .where(eq(moneyRequests.id, requestId))
      .for("update");
    if (!row) throw notFound();
    return row;
  }

  private async getById(requestId: string): Promise<MoneyRequest> {
    const db = this.database.db;
    const [row] = await db
      .select()
      .from(moneyRequests)
      .where(eq(moneyRequests.id, requestId))
      .limit(1);
    if (!row) throw notFound();
    const emails = await this.actorEmails(db, [row]);
    return this.toMoneyRequest(row, emails);
  }

  private async actorEmails(
    executor: DbExecutor,
    rows: readonly MoneyRequestRow[],
  ): Promise<Map<string, string>> {
    const ids = new Set<string>();
    for (const row of rows) {
      ids.add(row.requestedBy);
      if (row.decidedBy !== null) ids.add(row.decidedBy);
    }
    if (ids.size === 0) return new Map();
    const adminRows = await executor
      .select({ id: admins.id, email: admins.email })
      .from(admins)
      .where(inArray(admins.id, [...ids]));
    return new Map(adminRows.map((row) => [row.id, row.email]));
  }

  private toMoneyRequest(row: MoneyRequestRow, emails: ReadonlyMap<string, string>): MoneyRequest {
    const actor = (id: string) => ({
      id,
      emailMasked: maskAdminEmail(emails.get(id) ?? ""),
    });
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      amountCents: row.amountCents,
      target: {
        ...(row.loadId !== null && { loadId: row.loadId }),
        ...(row.userId !== null && { userId: row.userId }),
        ...(row.paymentEndToEndId !== null && { paymentEndToEndId: row.paymentEndToEndId }),
      },
      reason: row.reason,
      driverMessage: row.driverMessage,
      requestedBy: actor(row.requestedBy),
      decidedBy: row.decidedBy === null ? null : actor(row.decidedBy),
      createdAt: row.createdAt.toISOString(),
      notBefore: row.notBefore?.toISOString() ?? null,
      decidedAt: row.decidedAt?.toISOString() ?? null,
      failureCode: row.failureCode,
    };
  }

  /** Only the safe audit fields, never the driver message, e-mails, CPF or Pix keys. */
  private snapshot(row: MoneyRequestRow): {
    id: string;
    kind: MoneyRequestRow["kind"];
    status: MoneyRequestRow["status"];
    amountCents: number;
    loadId: string | null;
    userId: string | null;
    paymentEndToEndId: string | null;
  } {
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      amountCents: row.amountCents,
      loadId: row.loadId,
      userId: row.userId,
      paymentEndToEndId: row.paymentEndToEndId,
    };
  }

  private throwMapped(error: unknown): never {
    const code = moneyRequestConflictCode(error);
    if (code !== null) {
      const body: ApiError = { code };
      throw new ConflictException(body);
    }
    throw error;
  }
}
