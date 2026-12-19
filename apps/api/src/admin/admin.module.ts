import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { MailModule } from "../mail/mail.module.js";
import { AdminController } from "./admin.controller.js";
import { AdminActionsService } from "./admin-actions.service.js";
import { AdminAuthService } from "./admin-auth.service.js";
import { AdminIpGuard } from "./admin-ip.guard.js";
import { AdminSessionGuard } from "./admin-session.guard.js";
import { AdminSessionService } from "./admin-session.service.js";

/**
 * Support panel (part 12): own accounts, sign-in with emailed code, own sessions and append-only
 * audit log. AdminActionsService and AdminSessionService are exported for the panel routes of
 * later stages.
 */
@Module({
  imports: [AuthModule, MailModule],
  controllers: [AdminController],
  providers: [
    AdminActionsService,
    AdminAuthService,
    AdminIpGuard,
    AdminSessionGuard,
    AdminSessionService,
  ],
  exports: [AdminActionsService, AdminSessionService],
})
export class AdminModule {}
