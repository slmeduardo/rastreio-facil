import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.js";
import { ConsoleMailer } from "./console.mailer.js";
import { Mailer } from "./mailer.js";
import { MemoryMailer } from "./memory.mailer.js";
import { SmtpMailer } from "./smtp.mailer.js";

export interface MailConfig {
  MAIL_TRANSPORT: Env["MAIL_TRANSPORT"];
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_USER?: string;
  SMTP_PASSWORD?: string;
  MAIL_FROM?: string;
}

function requiredSmtp(name: string, value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is required when MAIL_TRANSPORT=smtp`);
  }
  return value;
}

/** The implementation of `Mailer` for a transport (pure, so the factory is unit tested). */
export function createMailer(config: MailConfig): Mailer {
  switch (config.MAIL_TRANSPORT) {
    case "console":
      return new ConsoleMailer();
    case "memory":
      return new MemoryMailer();
    case "smtp":
      return new SmtpMailer({
        host: requiredSmtp("SMTP_HOST", config.SMTP_HOST),
        port: config.SMTP_PORT ?? 465,
        user: requiredSmtp("SMTP_USER", config.SMTP_USER),
        password: requiredSmtp("SMTP_PASSWORD", config.SMTP_PASSWORD),
        from: requiredSmtp("MAIL_FROM", config.MAIL_FROM),
      });
    default: {
      const unknown: never = config.MAIL_TRANSPORT;
      throw new Error(`Unknown mail transport: ${String(unknown)}`);
    }
  }
}

/** Provides `Mailer`, chosen by `MAIL_TRANSPORT` (no default: env.ts refuses to boot without it). */
@Module({
  providers: [
    {
      provide: Mailer,
      useFactory: (config: ConfigService<Env, true>) =>
        createMailer({
          MAIL_TRANSPORT: config.get("MAIL_TRANSPORT", { infer: true }),
          SMTP_HOST: config.get("SMTP_HOST", { infer: true }),
          SMTP_PORT: config.get("SMTP_PORT", { infer: true }),
          SMTP_USER: config.get("SMTP_USER", { infer: true }),
          SMTP_PASSWORD: config.get("SMTP_PASSWORD", { infer: true }),
          MAIL_FROM: config.get("MAIL_FROM", { infer: true }),
        }),
      inject: [ConfigService],
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
