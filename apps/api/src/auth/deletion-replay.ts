import { Logger } from "@nestjs/common";
import type { AuthUser } from "@rastreio/shared";
import { eq } from "drizzle-orm";
import type { Database, DbExecutor } from "../db/database.service.js";
import { users } from "../db/schema.js";
import type { AccountDeletionBlocker } from "./account-deletion.service.js";

/**
 * Strict line format of the API log (part 18): the exact words `account deleted ` followed by a
 * canonical lowercase UUID. `account deletion replayed <uuid>` does not match, so replayed lines
 * are never read as new deletions.
 */
export const DELETION_LOG_PATTERN =
  /account deleted ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/g;

/** Safety cap on distinct ids in one run: more than this stops before writing anything. */
export const MAX_REPLAY_IDS = 100_000;

/** Unique lowercase canonical UUIDs of `account deleted <uuid>`, in the order they appear. */
export function extractDeletedIds(logText: string): string[] {
  DELETION_LOG_PATTERN.lastIndex = 0;
  const ids = new Set<string>();
  for (const match of logText.matchAll(DELETION_LOG_PATTERN)) {
    const id = match[1];
    if (id !== undefined) ids.add(id);
  }
  return [...ids];
}

export type ReplayResult =
  | { kind: "deleted" | "would_delete" | "already_deleted" | "missing" }
  | { kind: "blocked"; code: "active_load" | "withdrawal_pending" }
  | { kind: "failed"; error: string };

export interface ReplayDeps {
  db: Database;
  findBlocker: (
    executor: DbExecutor,
    user: Pick<AuthUser, "id">,
  ) => Promise<AccountDeletionBlocker | null>;
  eraseLocked: (executor: DbExecutor, userId: string) => Promise<Date>;
}

const logger = new Logger("DeletionReplay");

/** Thrown inside a dry-run transaction so it always rolls back, carrying the classification out. */
class DryRunRollback extends Error {
  constructor(readonly result: ReplayResult) {
    super("dry run");
  }
}

function errorName(error: unknown): string {
  if (error instanceof Error && error.name !== "") return error.name;
  return "Error";
}

/**
 * Replays one account deletion (part 18). One transaction per account, locking the `users` row
 * `FOR UPDATE`: missing → missing; deleted → already_deleted; controller blocker → blocked with
 * the code and no write; otherwise the shared erase step → deleted (logged as
 * `account deletion replayed <uuid>`). Any other error becomes `failed` with only the error name.
 * A dry run runs the same classification and erase inside a transaction that is rolled back, and
 * reports `would_delete` instead of `deleted`; it logs and sends no mail either way.
 */
export async function replayAccount(
  deps: ReplayDeps,
  userId: string,
  { dryRun }: { dryRun: boolean },
): Promise<ReplayResult> {
  let result: ReplayResult;
  try {
    result = await deps.db.transaction(async (tx): Promise<ReplayResult> => {
      const [locked] = await tx
        .select({ deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, userId))
        .for("update");
      let outcome: ReplayResult;
      if (!locked) {
        outcome = { kind: "missing" };
      } else if (locked.deletedAt !== null) {
        outcome = { kind: "already_deleted" };
      } else {
        const blocker = await deps.findBlocker(tx, { id: userId });
        if (blocker !== null) {
          if (blocker.code === "active_load" || blocker.code === "withdrawal_pending") {
            outcome = { kind: "blocked", code: blocker.code };
          } else {
            throw new Error("unexpected deletion blocker");
          }
        } else {
          await deps.eraseLocked(tx, userId);
          outcome = { kind: dryRun ? "would_delete" : "deleted" };
        }
      }
      if (dryRun) throw new DryRunRollback(outcome);
      return outcome;
    });
  } catch (error: unknown) {
    if (error instanceof DryRunRollback) return error.result;
    return { kind: "failed", error: errorName(error) };
  }
  if (result.kind === "deleted") logger.log(`account deletion replayed ${userId}`);
  return result;
}

/** One output line per account: `<uuid> <kind>`, `<uuid> blocked <code>` or `<uuid> failed <name>`. */
export function formatReplayLine(userId: string, result: ReplayResult): string {
  switch (result.kind) {
    case "blocked":
      return `${userId} blocked ${result.code}`;
    case "failed":
      return `${userId} failed ${result.error}`;
    default:
      return `${userId} ${result.kind}`;
  }
}

/** Totals line; a dry run shows `would_delete=N` instead of `deleted=N`. */
export function formatReplayTotals(results: readonly ReplayResult[], dryRun: boolean): string {
  let deleted = 0;
  let wouldDelete = 0;
  let alreadyDeleted = 0;
  let missing = 0;
  let blocked = 0;
  let failed = 0;
  for (const result of results) {
    switch (result.kind) {
      case "deleted":
        deleted += 1;
        break;
      case "would_delete":
        wouldDelete += 1;
        break;
      case "already_deleted":
        alreadyDeleted += 1;
        break;
      case "missing":
        missing += 1;
        break;
      case "blocked":
        blocked += 1;
        break;
      case "failed":
        failed += 1;
        break;
    }
  }
  const first = dryRun ? `would_delete=${wouldDelete}` : `deleted=${deleted}`;
  return `replay: ${first} already_deleted=${alreadyDeleted} missing=${missing} blocked=${blocked} failed=${failed}`;
}

/** Exit code 1 when any account was blocked or failed, 0 otherwise. */
export function replayExitCode(results: readonly ReplayResult[]): number {
  return results.some((result) => result.kind === "blocked" || result.kind === "failed") ? 1 : 0;
}
