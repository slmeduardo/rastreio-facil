import { Logger } from "@nestjs/common";
import { Mailer, type MailMessage } from "./mailer.js";

/** `driver@example.com` → `d***@example.com`: enough to tell test accounts apart. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/**
 * Local machine only (`MAIL_TRANSPORT=console`): writes each email to the API log. The text holds a
 * password reset link valid for 60 minutes, which is a credential: the one conscious exception to
 * the log rules (docs/STACK.md). The recipient is masked.
 */
export class ConsoleMailer extends Mailer {
  private readonly logger = new Logger(ConsoleMailer.name);

  constructor() {
    super();
    this.logger.warn(
      "MAIL_TRANSPORT=console: password reset links are written to this log; use only on a local machine",
    );
  }

  send(message: MailMessage): Promise<void> {
    this.logger.log(`to: ${maskEmail(message.to)}\nsubject: ${message.subject}\n\n${message.text}`);
    return Promise.resolve();
  }
}
