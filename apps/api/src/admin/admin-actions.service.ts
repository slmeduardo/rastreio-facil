import { BadRequestException, Injectable } from "@nestjs/common";
import { type AdminAction, type ApiError } from "@rastreio/shared";
import { desc } from "drizzle-orm";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { adminActions } from "../db/schema.js";
import { ADMIN_ACTIONS_PAGE_SIZE, ADMIN_REASON_MAX_LENGTH } from "./admin.constants.js";

export interface AdminActionInput {
  adminId: string;
  ip: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  reason?: string | null;
  before?: unknown;
  after?: unknown;
}

export interface AdminMutationInput extends AdminActionInput {
  /** Required on mutating actions: 1 to 500 characters; validated by `requireReason`. */
  reason?: string | null;
}

/**
 * Append-only audit log of the support panel (part 12; rule 12). `record` inserts one row through
 * the caller's transaction; `recordMutation` is the helper for actions that change something and
 * demands a non-empty reason (`400 invalid_body` with `fields: ["reason"]` without it).
 */
@Injectable()
export class AdminActionsService {
  constructor(private readonly database: DatabaseService) {}

  async record(executor: DbExecutor, input: AdminActionInput): Promise<void> {
    await executor.insert(adminActions).values({
      adminId: input.adminId,
      ip: input.ip,
      action: input.action,
      targetType: input.targetType ?? null,
      targetId: input.targetId ?? null,
      reason: input.reason ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
    });
  }

  /** Trims and validates the mandatory reason of a mutating action. */
  requireReason(reason: string | null | undefined): string {
    const trimmed = typeof reason === "string" ? reason.trim() : "";
    if (trimmed.length < 1 || trimmed.length > ADMIN_REASON_MAX_LENGTH) {
      const body: ApiError = { code: "invalid_body", fields: ["reason"] };
      throw new BadRequestException(body);
    }
    return trimmed;
  }

  /** Records an action that changes something: refuses a missing, blank or too long reason. */
  async recordMutation(executor: DbExecutor, input: AdminMutationInput): Promise<void> {
    const reason = this.requireReason(input.reason);
    await this.record(executor, { ...input, reason });
  }

  /** The latest `ADMIN_ACTIONS_PAGE_SIZE` actions, newest first. */
  async listRecent(): Promise<AdminAction[]> {
    const rows = await this.database.db
      .select()
      .from(adminActions)
      .orderBy(desc(adminActions.at), desc(adminActions.id))
      .limit(ADMIN_ACTIONS_PAGE_SIZE);
    return rows.map((row) => ({
      id: row.id,
      adminId: row.adminId,
      at: row.at.toISOString(),
      ip: row.ip,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      reason: row.reason,
      before: row.before,
      after: row.after,
    }));
  }
}
