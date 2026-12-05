import {
  type ArgumentsHost,
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from "@nestjs/common";
import { apiErrorSchema } from "@rastreio/shared";
import { DrizzleQueryError } from "drizzle-orm/errors";
import postgres from "postgres";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { CapacityExceededError, TooManyAttemptsException } from "./http-errors.js";
import { SafeExceptionFilter } from "./safe-exception.filter.js";

const EMAIL = "ana@example.com";

interface Sent {
  status: number | undefined;
  body: unknown;
}

/** Runs the filter with a fake ArgumentsHost and returns what it sent, headers apart. */
function runWithHeaders(exception: unknown): { sent: Sent; headers: Record<string, string> } {
  const sent: Sent = { status: undefined, body: undefined };
  const headers: Record<string, string> = {};
  const reply = {
    status(code: number) {
      sent.status = code;
      return reply;
    },
    header(name: string, value: string) {
      headers[name] = value;
      return reply;
    },
    send(payload: unknown) {
      sent.body = payload;
      return reply;
    },
  };
  const host = {
    switchToHttp: () => ({ getResponse: () => reply }),
  } as unknown as ArgumentsHost;
  new SafeExceptionFilter().catch(exception, host);
  return { sent, headers };
}

function run(exception: unknown): Sent {
  return runWithHeaders(exception).sent;
}

function uniqueViolation(): postgres.PostgresError {
  return new postgres.PostgresError({
    message: 'duplicate key value violates unique constraint "users_email_unique"',
    code: "23505",
    constraint_name: "users_email_unique",
    detail: `Key (email)=(${EMAIL}) already exists.`,
    table_name: "users",
  });
}

let errorSpy: MockInstance<Logger["error"]>;

beforeEach(() => {
  errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

function loggedText(): string {
  return errorSpy.mock.calls.flat().map(String).join("\n");
}

describe("SafeExceptionFilter: database errors", () => {
  it("answers 500 internal_error and logs only name, code and constraint", () => {
    const error = new DrizzleQueryError(
      'insert into "users" ("email", "password_hash") values ($1, $2)',
      [EMAIL, "$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA"],
      uniqueViolation(),
    );

    const sent = run(error);

    expect(sent).toEqual({ status: 500, body: { code: "internal_error" } });
    expect(errorSpy).toHaveBeenCalledOnce();
    const text = loggedText();
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain("insert into");
    expect(text).not.toContain("argon2id");
    expect(text).not.toContain("Key (email)");
    expect(text).toContain("name=DrizzleQueryError");
    expect(text).toContain("name=PostgresError");
    expect(text).toContain("code=23505");
    expect(text).toContain("constraint_name=users_email_unique");
  });

  it("does not log the detail of a bare PostgresError", () => {
    const sent = run(uniqueViolation());

    expect(sent).toEqual({ status: 500, body: { code: "internal_error" } });
    const text = loggedText();
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain("duplicate key");
    expect(text).toContain("name=PostgresError code=23505 constraint_name=users_email_unique");
  });
});

describe("SafeExceptionFilter: other errors", () => {
  it("logs only the name and the stack frames of a plain Error", () => {
    const sent = run(new Error(EMAIL));

    expect(sent).toEqual({ status: 500, body: { code: "internal_error" } });
    const lines = loggedText().split("\n");
    expect(lines[0]).toBe("Request failed: name=Error");
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines.slice(1)) {
      expect(line.startsWith("    at ")).toBe(true);
    }
    expect(loggedText()).not.toContain(EMAIL);
  });

  it("drops every line of a multi-line message", () => {
    run(new TypeError(`first line\nsecond line with ${EMAIL}\n  third line`));

    const text = loggedText();
    expect(text).not.toContain(EMAIL);
    expect(text).not.toContain("first line");
    expect(text).not.toContain("third line");
    expect(text).toContain("name=TypeError");
  });

  it("drops a message line that looks like a stack frame", () => {
    run(new Error(`x\n    at ${EMAIL}`));

    const text = loggedText();
    expect(text).not.toContain(EMAIL);
    expect(text).toContain("name=Error");
    expect(text).toContain("    at ");
  });

  it("drops a code that is not an identifier", () => {
    run(Object.assign(new Error("boom"), { code: `bad ${EMAIL}` }));

    expect(loggedText()).not.toContain(EMAIL);
  });

  it("answers 500 for something that is not an Error", () => {
    expect(run(EMAIL)).toEqual({ status: 500, body: { code: "internal_error" } });
    expect(loggedText()).not.toContain(EMAIL);
  });
});

describe("SafeExceptionFilter: HTTP exceptions", () => {
  it("passes a valid ApiError body through with its status, without logging", () => {
    const sent = run(new ConflictException({ code: "email_taken" }));

    expect(sent).toEqual({ status: 409, body: { code: "email_taken" } });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("passes active_load with its loadStatus (plan 0008)", () => {
    const sent = run(new ConflictException({ code: "active_load", loadStatus: "tracking" }));

    expect(sent).toEqual({ status: 409, body: { code: "active_load", loadStatus: "tracking" } });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("never passes an active_load with an extra property", () => {
    const sent = run(
      new ConflictException({ code: "active_load", loadStatus: "paid", email: EMAIL }),
    );

    expect(sent).toEqual({ status: 409, body: { code: "bad_request" } });
    expect(JSON.stringify(sent.body)).not.toContain(EMAIL);
  });

  it("passes invalid_body with its fields", () => {
    const sent = run(new BadRequestException({ code: "invalid_body", fields: ["email"] }));

    expect(sent).toEqual({ status: 400, body: { code: "invalid_body", fields: ["email"] } });
  });

  it.each<[string, HttpException, number, unknown]>([
    [
      "400 (malformed JSON)",
      new HttpException("Unexpected token in JSON", 400),
      400,
      { code: "invalid_body", fields: [] },
    ],
    ["401", new HttpException("Unauthorized", 401), 401, { code: "unauthorized" }],
    ["403", new HttpException("Forbidden", 403), 403, { code: "forbidden" }],
    ["404", new NotFoundException("Cannot GET /nope"), 404, { code: "not_found" }],
    ["413", new PayloadTooLargeException(), 413, { code: "payload_too_large" }],
    ["405", new HttpException("Method Not Allowed", 405), 405, { code: "bad_request" }],
    [
      "an ApiError body with an extra property",
      new BadRequestException({ code: "invalid_body", fields: [], value: "secret" }),
      400,
      { code: "invalid_body", fields: [] },
    ],
  ])("normalizes the default Nest body for %s", (_label, exception, status, body) => {
    const sent = run(exception);

    expect(sent).toEqual({ status, body });
    expect(apiErrorSchema.safeParse(sent.body).success).toBe(true);
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("maps 503 to service_unavailable and logs it", () => {
    const sent = run(new HttpException({ status: "error" }, HttpStatus.SERVICE_UNAVAILABLE));

    expect(sent).toEqual({ status: 503, body: { code: "service_unavailable" } });
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("maps another 5xx to internal_error", () => {
    expect(run(new HttpException("Bad Gateway", 502))).toEqual({
      status: 502,
      body: { code: "internal_error" },
    });
  });
});

describe("SafeExceptionFilter: retryable errors", () => {
  it("answers 429 too_many_attempts with Retry-After, without logging", () => {
    const { sent, headers } = runWithHeaders(new TooManyAttemptsException(720));

    expect(sent).toEqual({ status: 429, body: { code: "too_many_attempts" } });
    expect(headers).toEqual({ "Retry-After": "720" });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("answers 503 service_unavailable with Retry-After: 1 for CapacityExceededError, without logging", () => {
    const { sent, headers } = runWithHeaders(new CapacityExceededError());

    expect(sent).toEqual({ status: 503, body: { code: "service_unavailable" } });
    expect(headers).toEqual({ "Retry-After": "1" });
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("still answers 500 and logs a plain Error, without Retry-After", () => {
    const { sent, headers } = runWithHeaders(new Error("boom"));

    expect(sent).toEqual({ status: 500, body: { code: "internal_error" } });
    expect(headers).toEqual({});
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("maps a bare 429 to too_many_attempts", () => {
    expect(run(new HttpException("Too Many Requests", 429))).toEqual({
      status: 429,
      body: { code: "too_many_attempts" },
    });
  });
});
