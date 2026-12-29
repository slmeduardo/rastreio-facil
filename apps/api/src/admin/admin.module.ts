import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { LoadsModule } from "../loads/loads.module.js";
import { MailModule } from "../mail/mail.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { WalletModule } from "../wallet/wallet.module.js";
import { AdminController } from "./admin.controller.js";
import { AdminActionsService } from "./admin-actions.service.js";
import { AdminAuthService } from "./admin-auth.service.js";
import { AdminIpGuard } from "./admin-ip.guard.js";
import { AdminPanelController } from "./admin-panel.controller.js";
import { AdminPanelService } from "./admin-panel.service.js";
import { AdminSessionGuard } from "./admin-session.guard.js";
import { AdminSessionService } from "./admin-session.service.js";
import { MoneyRequestsController } from "./money-requests.controller.js";
import { MoneyRequestsService } from "./money-requests.service.js";

/**
 * Support panel (part 12): own accounts, sign-in with emailed code, own sessions and append-only
 * audit log. AdminActionsService and AdminSessionService are exported for the panel routes of
 * later stages.
 */
@Module({
  imports: [AuthModule, LoadsModule, MailModule, PaymentsModule, WalletModule],
  controllers: [AdminController, AdminPanelController, MoneyRequestsController],
  providers: [
    AdminActionsService,
    AdminAuthService,
    AdminIpGuard,
    AdminPanelService,
    AdminSessionGuard,
    AdminSessionService,
    MoneyRequestsService,
  ],
  exports: [AdminActionsService, AdminSessionService],
})
export class AdminModule {}
