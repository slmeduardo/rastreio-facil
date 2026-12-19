import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthModule } from "../auth/auth.module.js";
import type { Env } from "../config/env.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { CreditsController } from "./credits.controller.js";
import { DriverLoadController } from "./driver-load.controller.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { DriverSwapService } from "./driver-swap.service.js";
import { DriverTrackingController } from "./driver-tracking.controller.js";
import { FraudFlagsService } from "./fraud-flags.service.js";
import { LoadAddressEditsService } from "./load-address-edits.service.js";
import { LoadClosingService } from "./load-closing.service.js";
import { LoadPaymentsController } from "./load-payments.controller.js";
import { LoadPaymentsService } from "./load-payments.service.js";
import { LoadsController } from "./loads.controller.js";
import { LoadsService } from "./loads.service.js";
import { ReceiptRetentionService } from "./receipt-retention.service.js";
import { LocalReceiptStorage, ReceiptStorage } from "./receipt-storage.js";
import { RouteSummaryService } from "./route-summary.service.js";
import { TrackingService } from "./tracking.service.js";

/** Loads: owns their state; moves money only through payments/ (direction `loads → payments`). */
@Module({
  imports: [AuthModule, PaymentsModule],
  controllers: [
    LoadsController,
    LoadPaymentsController,
    DriverLoadController,
    DriverTrackingController,
    CreditsController,
  ],
  providers: [
    LoadsService,
    LoadPaymentsService,
    DriverLoadsService,
    TrackingService,
    LoadClosingService,
    LoadAddressEditsService,
    DriverSwapService,
    FraudFlagsService,
    RouteSummaryService,
    ReceiptRetentionService,
    {
      provide: ReceiptStorage,
      useFactory: (config: ConfigService<Env, true>) =>
        new LocalReceiptStorage(config.get("RECEIPT_STORAGE_DIR", { infer: true }), {
          nodeEnv: config.get("NODE_ENV", { infer: true }),
          databaseUrl: config.get("DATABASE_URL", { infer: true }),
        }),
      inject: [ConfigService],
    },
  ],
  exports: [LoadsService, LoadPaymentsService],
})
export class LoadsModule {}
