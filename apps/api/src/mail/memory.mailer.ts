import { Mailer, type MailMessage } from "./mailer.js";

/**
 * Tests only (`MAIL_TRANSPORT=memory`, vitest.integration.config.ts): keeps every message in the
 * process. `send` records synchronously, before returning, so a test sees the email right after the
 * response even though the caller does not await the send.
 */
export class MemoryMailer extends Mailer {
  readonly sent: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }

  /** Messages to one recipient (tests filter by their own unique email). */
  sentTo(email: string): MailMessage[] {
    return this.sent.filter((message) => message.to === email);
  }
}
