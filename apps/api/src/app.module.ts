import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { AdminModule } from "./admin/admin.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { SessionGuard } from "./auth/session.guard.js";
import { SafeExceptionFilter } from "./common/safe-exception.filter.js";
import { validateEnv } from "./config/env.js";
import { DatabaseModule } from "./db/database.module.js";
import { HealthModule } from "./health/health.module.js";
import { DevPixModule } from "./loads/dev-pix.module.js";
import { LoadsModule } from "./loads/loads.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";
import { PaymentsModule } from "./payments/payments.module.js";
import { PlacesModule } from "./places/places.module.js";
import { WalletModule } from "./wallet/wallet.module.js";

/** Root module: infrastructure first, then one module per business domain. */
@Module({
  imports: [
    // The .env file is loaded by load-env.ts (main.ts only); tests never read the developer's
    // apps/api/.env (vitest.integration.config.ts sets the env). Same raw env as `readBootEnv`.
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, validate: validateEnv }),
    DatabaseModule,
    HealthModule,
    AuthModule,
    AdminModule,
    PaymentsModule,
    LoadsModule,
    NotificationsModule,
    PlacesModule,
    WalletModule,
    // The payment simulation does not exist with a real provider.
    ...(process.env.PIX_PROVIDER === "fake" ? [DevPixModule] : []),
  ],
  providers: [
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_FILTER, useClass: SafeExceptionFilter },
  ],
})
export class AppModule {}
