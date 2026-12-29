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
