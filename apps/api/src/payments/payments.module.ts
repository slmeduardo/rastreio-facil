import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.js";
import { FakePixProvider } from "./fake-pix-provider.js";
import { PixProvider } from "./pix-provider.js";

/** The implementation of `PixProvider` for the env (pure, so the factory is unit tested). */
export function createPixProvider(
  config: Pick<Env, "PIX_PROVIDER" | "NODE_ENV" | "DATABASE_URL">,
): PixProvider {
  switch (config.PIX_PROVIDER) {
    case "fake":
      return new FakePixProvider({ nodeEnv: config.NODE_ENV, databaseUrl: config.DATABASE_URL });
    default: {
      const unknown: never = config.PIX_PROVIDER;
      throw new Error(`Unknown Pix provider: ${String(unknown)}`);
    }
  }
}

/** Provides `PixProvider`, chosen by `PIX_PROVIDER`. */
@Module({
  providers: [
    {
      provide: PixProvider,
      useFactory: (config: ConfigService<Env, true>) =>
        createPixProvider({
          PIX_PROVIDER: config.get("PIX_PROVIDER", { infer: true }),
          NODE_ENV: config.get("NODE_ENV", { infer: true }),
          DATABASE_URL: config.get("DATABASE_URL", { infer: true }),
        }),
      inject: [ConfigService],
    },
  ],
  exports: [PixProvider],
})
export class PaymentsModule {}
