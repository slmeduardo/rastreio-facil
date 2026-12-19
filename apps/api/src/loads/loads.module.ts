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
import { S3ReceiptStorage } from "./s3-receipt-storage.js";
import { TrackingService } from "./tracking.service.js";

function requiredS3(name: string, value: string | undefined): string {
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is required when RECEIPT_STORAGE=s3`);
  }
  return value;
}

/** Chooses `ReceiptStorage` by `RECEIPT_STORAGE` (no default: env.ts refuses to boot without it). */
function createReceiptStorage(config: ConfigService<Env, true>): ReceiptStorage {
  const storage = config.get("RECEIPT_STORAGE", { infer: true });
  switch (storage) {
    case "local":
      return new LocalReceiptStorage(config.get("RECEIPT_STORAGE_DIR", { infer: true }), {
        nodeEnv: config.get("NODE_ENV", { infer: true }),
        databaseUrl: config.get("DATABASE_URL", { infer: true }),
      });
    case "s3":
      return new S3ReceiptStorage({
        endpoint: requiredS3("S3_ENDPOINT", config.get("S3_ENDPOINT", { infer: true })),
        region: config.get("S3_REGION", { infer: true }),
        bucket: requiredS3("S3_BUCKET", config.get("S3_BUCKET", { infer: true })),
        accessKeyId: requiredS3(
          "S3_ACCESS_KEY_ID",
          config.get("S3_ACCESS_KEY_ID", { infer: true }),
        ),
        secretAccessKey: requiredS3(
          "S3_SECRET_ACCESS_KEY",
          config.get("S3_SECRET_ACCESS_KEY", { infer: true }),
        ),
      });
    default: {
      const unknown: never = storage;
      throw new Error(`Unknown receipt storage: ${String(unknown)}`);
    }
  }
}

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
      useFactory: createReceiptStorage,
      inject: [ConfigService],
    },
  ],
  exports: [LoadsService, LoadPaymentsService],
})
export class LoadsModule {}
