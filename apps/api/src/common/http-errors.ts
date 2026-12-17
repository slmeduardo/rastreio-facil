import { HttpException, HttpStatus } from "@nestjs/common";
import type { ApiError } from "@rastreio/shared";

/**
 * Retryable errors carry their `Retry-After` (seconds) to the SafeExceptionFilter, which sets the
 * header.
 */

/** `429 too_many_attempts`: an attempt limit was reached (rule 11). */
export class TooManyAttemptsException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    const body: ApiError = { code: "too_many_attempts" };
    super(body, HttpStatus.TOO_MANY_REQUESTS);
  }
}

/**
 * Load shedding: too many password hashes already waiting in this process. Not an HTTP exception
 * (the limiter knows nothing about HTTP); the filter turns it into `503 service_unavailable` with
 * `Retry-After: 1` and does not log it.
 */
export class CapacityExceededError extends Error {
  readonly retryAfterSeconds = 1;

  constructor() {
    super("Capacity exceeded");
    this.name = "CapacityExceededError";
  }
}
