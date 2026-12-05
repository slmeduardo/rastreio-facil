import type { Logger } from "@nestjs/common";
import { describeError } from "../common/safe-exception.filter.js";
import type { Mailer, MailMessage } from "./mailer.js";

/**
 * Sends without blocking the response (decision 7 of plan 0006). A rejection, and also a `send` that
 * throws synchronously, becomes one `logger.error` with `context` and `describeError` only: never
 * the message, the recipient or the error text, and never a `500` that would reveal the account.
 */
export function sendInBackground(
  mailer: Mailer,
  message: MailMessage,
  logger: Logger,
  context: string,
): void {
  void Promise.resolve()
    .then(() => mailer.send(message))
    .catch((error: unknown) => {
      logger.error(`${context}\n${describeError(error)}`);
    });
}
