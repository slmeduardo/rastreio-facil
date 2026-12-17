import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.js";
import { ConsoleMailer } from "./console.mailer.js";
import { Mailer } from "./mailer.js";
import { MemoryMailer } from "./memory.mailer.js";

/** The implementation of `Mailer` for a transport (pure, so the factory is unit tested). */
export function createMailer(transport: Env["MAIL_TRANSPORT"]): Mailer {
  switch (transport) {
    case "console":
      return new ConsoleMailer();
    case "memory":
      return new MemoryMailer();
    default: {
      const unknown: never = transport;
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
        createMailer(config.get("MAIL_TRANSPORT", { infer: true })),
      inject: [ConfigService],
    },
  ],
  exports: [Mailer],
})
export class MailModule {}
