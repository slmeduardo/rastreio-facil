import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import { type ApiError, apiErrorSchema } from "@rastreio/shared";
import { pgErrorInfo } from "./db-errors.js";

/** The part of the Fastify reply the filter needs (fastify is not a direct dependency). */
interface Reply {
  status(statusCode: number): Reply;
  send(payload: unknown): unknown;
}

/** Only identifiers reach the log: anything else (a message slipped into `code`) is dropped. */
const SAFE_IDENTIFIER = /^[A-Za-z0-9_.$-]{1,128}$/;
const STACK_FRAME_PREFIX = "    at ";

/**
 * Global filter (decision 5 of plan 0003):
 * - every error response is an `ApiError` from @rastreio/shared, including the ones the Fastify
 *   adapter creates (malformed JSON, body too large, unknown route);
 * - errors that become 5xx are logged by allowlist only: name, code, constraint name (also for one
 *   level of `cause`) and stack frames. Never the message, `detail`, query, parameters, the whole
 *   `cause` or the error object: they may carry emails, hashes and SQL. 4xx is not logged.
 */
@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(SafeExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, body } = toResponse(exception);
    if (status >= 500) {
      this.logger.error(describeError(exception));
    }
    host.switchToHttp().getResponse<Reply>().status(status).send(body);
  }
}

function toResponse(exception: unknown): { status: number; body: ApiError } {
  if (!(exception instanceof HttpException)) {
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: { code: "internal_error" } };
  }
  const status = exception.getStatus();
  if (status < 400 || status > 599) {
    return { status: HttpStatus.INTERNAL_SERVER_ERROR, body: { code: "internal_error" } };
  }
  const parsed = apiErrorSchema.safeParse(exception.getResponse());
  if (parsed.success) {
    return { status, body: parsed.data };
  }
  return { status, body: bodyForStatus(status) };
}

function bodyForStatus(status: number): ApiError {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return { code: "invalid_body", fields: [] };
    case HttpStatus.UNAUTHORIZED:
      return { code: "unauthorized" };
    case HttpStatus.FORBIDDEN:
      return { code: "forbidden" };
    case HttpStatus.NOT_FOUND:
      return { code: "not_found" };
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return { code: "payload_too_large" };
    case HttpStatus.SERVICE_UNAVAILABLE:
      return { code: "service_unavailable" };
    default:
      return status < 500 ? { code: "bad_request" } : { code: "internal_error" };
  }
}

/** Builds the log line from allowlisted fields only. */
export function describeError(error: unknown): string {
  const parts = [`Request failed: ${summarize(error)}`];
  if (error instanceof Error && error.cause !== undefined) {
    parts.push(`cause: ${summarize(error.cause)}`);
  }
  return [parts.join("; "), ...stackFrames(error)].join("\n");
}

/**
 * Stack frames only. The stack starts with "Name: message", as many lines as the message has, and a
 * message line may itself look like a frame ("x\n    at ana@example.com"), so those lines are skipped
 * before keeping the ones that start with `    at `.
 */
function stackFrames(error: unknown): string[] {
  if (!(error instanceof Error) || typeof error.stack !== "string") return [];
  const headerLines = String(error.message).split("\n").length;
  return error.stack
    .split("\n")
    .slice(headerLines)
    .filter((line) => line.startsWith(STACK_FRAME_PREFIX));
}

function summarize(error: unknown): string {
  if (!(error instanceof Error)) {
    return `name=${typeof error}`;
  }
  const fields: string[] = [`name=${safe(error.constructor.name) ?? safe(error.name) ?? "Error"}`];
  const pg = pgErrorInfo(error);
  const code = pg?.code ?? readCode(error);
  if (code !== undefined) fields.push(`code=${code}`);
  const constraint = pg?.constraint === undefined ? undefined : safe(pg.constraint);
  if (constraint !== undefined) fields.push(`constraint_name=${constraint}`);
  return fields.join(" ");
}

function readCode(error: Error): string | undefined {
  const code: unknown = "code" in error ? error.code : undefined;
  return typeof code === "string" ? safe(code) : undefined;
}

function safe(value: string): string | undefined {
  return SAFE_IDENTIFIER.test(value) ? value : undefined;
}
