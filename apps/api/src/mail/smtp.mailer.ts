import type { OnApplicationShutdown } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";
import { Mailer, type MailMessage } from "./mailer.js";

/** Connection timeout of the SMTP transport (seconds in the spec: 10 s). */
export const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
/** Response timeout of the SMTP transport (20 s). */
export const SMTP_RESPONSE_TIMEOUT_MS = 20_000;
/** At most two pooled connections, reused across sends. */
const SMTP_MAX_CONNECTIONS = 2;

export interface SmtpMailerOptions {
  host: string;
  port: number;
  user: string;
  password: string;
  from: string;
  /** Tests only, against a local server with a self-signed certificate. */
  allowSelfSigned?: boolean;
  /** Tests only, to exercise the timeout without waiting the default 10 s / 20 s. */
  connectionTimeoutMs?: number;
  responseTimeoutMs?: number;
}

/**
 * Real mail transport (`MAIL_TRANSPORT=smtp`, part 15): nodemailer over TLS.
 * - Port 465 uses direct TLS; any other port requires STARTTLS (`requireTLS`).
 * - The server certificate is always verified, unless tests opt into `allowSelfSigned`.
 * - Connection in up to 10 s, response in up to 20 s, plain-text only (no HTML).
 * - Pooled with at most two connections, reused between sends; `close` shuts the pool down and
 *   `onApplicationShutdown` closes it after HTTP stops accepting requests, so a late mail still
 *   finds the pool open.
 * - Never logs: the caller logs failures only through `describeError`, and the thrown error
 *   carries no recipient, subject or text in its message.
 */
export class SmtpMailer extends Mailer implements OnApplicationShutdown {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(options: SmtpMailerOptions) {
    super();
    const secure = options.port === 465;
    this.from = options.from;
    this.transporter = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure,
      requireTLS: !secure,
      auth: { user: options.user, pass: options.password },
      pool: true,
      maxConnections: SMTP_MAX_CONNECTIONS,
      maxMessages: Number.POSITIVE_INFINITY,
      connectionTimeout: options.connectionTimeoutMs ?? SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: options.connectionTimeoutMs ?? SMTP_CONNECTION_TIMEOUT_MS,
      socketTimeout: options.responseTimeoutMs ?? SMTP_RESPONSE_TIMEOUT_MS,
      tls: { rejectUnauthorized: options.allowSelfSigned !== true },
      logger: false,
      debug: false,
    });
  }

  async send(message: MailMessage): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
    } catch (error: unknown) {
      // The original SMTP error text can echo the rejected recipient; keep it only as `cause`,
      // which `describeError` summarizes by allowlisted fields (name, code).
      throw new Error("SMTP delivery failed", { cause: error });
    }
  }

  close(): Promise<void> {
    this.transporter.close();
    return Promise.resolve();
  }

  async onApplicationShutdown(): Promise<void> {
    await this.close();
  }
}
