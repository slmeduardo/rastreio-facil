import { Logger } from "@nestjs/common";
import { Mailer, type MailMessage } from "./mailer.js";

/**
 * `driver@example.com` → `d***@example.com`: enough to tell test accounts apart. A local part of up
 * to 2 characters would be revealed by its first letter, so it becomes `***@example.com`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  if (at <= 2) return `***${email.slice(at)}`;
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/**
 * Local machine only (`MAIL_TRANSPORT=console`): writes each email to the API log. The text holds a
 * link with a token (password reset, email verification), which is a credential: the one conscious
 * exception to the log rules (docs/architecture/api.md). The recipient is masked.
 */
export class ConsoleMailer extends Mailer {
  private readonly logger = new Logger(ConsoleMailer.name);

  constructor() {
    super();
    this.logger.warn(
      "MAIL_TRANSPORT=console: links with tokens are written to this log; use only on a local machine",
    );
  }

  send(message: MailMessage): Promise<void> {
    this.logger.log(`to: ${maskEmail(message.to)}\nsubject: ${message.subject}\n\n${message.text}`);
    return Promise.resolve();
  }
}
