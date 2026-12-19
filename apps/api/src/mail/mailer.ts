/** One plain-text email (decision 12 of plan 0005: no HTML yet). */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Sends transactional email. An abstract class, so it is also the Nest injection token; the
 * implementation is chosen by `MAIL_TRANSPORT` (mail.module.ts). Callers never await it on the
 * response path: they use `sendInBackground` (send-in-background.ts), which logs failures only with
 * `describeError` (never the message or the recipient).
 */
export abstract class Mailer {
  abstract send(message: MailMessage): Promise<void>;

  /** Releases transport resources (the SMTP pool, for example); nothing to do by default. */
  close(): Promise<void> {
    return Promise.resolve();
  }
}
