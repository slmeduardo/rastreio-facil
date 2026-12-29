import type { ApiErrorCode } from "@rastreio/shared";
import { DrizzleQueryError } from "drizzle-orm/errors";
import postgres from "postgres";

export interface PgErrorInfo {
  /** SQLSTATE, e.g. `23505` for a unique violation. */
  code: string;
  constraint?: string;
}

/**
 * The only place that knows the shape of a driver error: a `DrizzleQueryError` wraps the
 * postgres.js `PostgresError` in `cause`. Returns only the SQLSTATE and the constraint name,
 * never the message, `detail`, query or parameters (they carry personal data).
 */
export function pgErrorInfo(error: unknown): PgErrorInfo | null {
  const candidate = error instanceof DrizzleQueryError ? error.cause : error;
  if (!(candidate instanceof postgres.PostgresError) || typeof candidate.code !== "string") {
    return null;
  }
  const constraint = candidate.constraint_name;
  return typeof constraint === "string"
    ? { code: candidate.code, constraint }
    : { code: candidate.code };
}

const UNIQUE_VIOLATION = "23505";
const CHECK_VIOLATION = "23514";

export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const info = pgErrorInfo(error);
  return info?.code === UNIQUE_VIOLATION && info.constraint === constraint;
}

export function isCheckViolation(error: unknown, constraint: string): boolean {
  const info = pgErrorInfo(error);
  return info?.code === CHECK_VIOLATION && info.constraint === constraint;
}

export type MoneyRequestConflictCode = Extract<
  ApiErrorCode,
  | "money_request_not_pending"
  | "money_request_self_approval"
  | "money_request_too_early"
  | "money_request_invalid_target"
  | "money_request_duplicate"
>;

const MONEY_REQUEST_CONSTRAINT_CODES: Readonly<Record<string, MoneyRequestConflictCode>> = {
  money_request_invalid_target: "money_request_invalid_target",
  money_request_self_approval: "money_request_self_approval",
  money_request_too_early: "money_request_too_early",
  money_request_not_pending: "money_request_not_pending",
  money_request_expired: "money_request_not_pending",
  money_request_immutable: "money_request_not_pending",
};

/**
 * Maps the money request guards of migration 0045 to the shared 409 error code. The triggers name
 * their constraint after the error prefix, so the message (which may carry no personal data but is
 * still never needed) does not have to be read.
 */
export function moneyRequestConflictCode(error: unknown): MoneyRequestConflictCode | null {
  const info = pgErrorInfo(error);
  if (info === null) return null;
  if (
    info.code === UNIQUE_VIOLATION &&
    info.constraint === "money_requests_pending_target_unique"
  ) {
    return "money_request_duplicate";
  }
  if (info.code !== CHECK_VIOLATION || info.constraint === undefined) return null;
  return MONEY_REQUEST_CONSTRAINT_CODES[info.constraint] ?? null;
}
