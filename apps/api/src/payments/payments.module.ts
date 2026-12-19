import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.js";
import { type Database, DatabaseService } from "../db/database.service.js";
import { MailModule } from "../mail/mail.module.js";
import { CashReconciliationService } from "./cash-reconciliation.service.js";
import { DriverWalletService } from "./driver-wallet.service.js";
import { FakePayoutProvider } from "./fake-payout-provider.js";
import { FakePixProvider } from "./fake-pix-provider.js";
import { FinancialRetentionService } from "./financial-retention.service.js";
import { PayoutProvider } from "./payout-provider.js";
import { PixChargesService } from "./pix-charges.service.js";
import { PixProvider } from "./pix-provider.js";
import { PixRecordsService } from "./pix-records.service.js";
import { ShipperCreditService } from "./shipper-credit.service.js";

/** The implementation of `PixProvider` for the env (pure, so the factory is unit tested). */
export function createPixProvider(
  config: Pick<Env, "PIX_PROVIDER" | "NODE_ENV" | "DATABASE_URL">,
  database?: Database,
): PixProvider {
  switch (config.PIX_PROVIDER) {
    case "fake":
      return new FakePixProvider({
        nodeEnv: config.NODE_ENV,
        databaseUrl: config.DATABASE_URL,
        database,
      });
    default: {
      const unknown: never = config.PIX_PROVIDER;
      throw new Error(`Unknown Pix provider: ${String(unknown)}`);
    }
  }
}

/** Pix charges and records, shipper credit and `PixProvider` (chosen by `PIX_PROVIDER`). */
@Module({
  imports: [MailModule],
  providers: [
    {
      provide: PixProvider,
      useFactory: (config: ConfigService<Env, true>, database: DatabaseService) =>
        createPixProvider(
          {
            PIX_PROVIDER: config.get("PIX_PROVIDER", { infer: true }),
            NODE_ENV: config.get("NODE_ENV", { infer: true }),
            DATABASE_URL: config.get("DATABASE_URL", { infer: true }),
          },
          database.db,
        ),
      inject: [ConfigService, DatabaseService],
    },
    {
      // Same provider and same local-only guard as the incoming Pix (PIX_PROVIDER).
      provide: PayoutProvider,
      useFactory: (config: ConfigService<Env, true>) =>
        new FakePayoutProvider({
          nodeEnv: config.get("NODE_ENV", { infer: true }),
          databaseUrl: config.get("DATABASE_URL", { infer: true }),
        }),
      inject: [ConfigService],
    },
    CashReconciliationService,
    DriverWalletService,
    FinancialRetentionService,
    PixChargesService,
    PixRecordsService,
    ShipperCreditService,
  ],
  exports: [
    CashReconciliationService,
    PayoutProvider,
    DriverWalletService,
    PixProvider,
    PixChargesService,
    PixRecordsService,
    ShipperCreditService,
  ],
})
export class PaymentsModule {}
