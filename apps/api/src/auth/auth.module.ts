import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { AccountController } from "./account.controller.js";
import { AccountDeletionService } from "./account-deletion.service.js";
import { AccountExportService } from "./account-export.service.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { BanService } from "./ban.service.js";
import { DeviceService } from "./device.service.js";
import { EmailTokenService } from "./email-token.service.js";
import { EmailVerificationController } from "./email-verification.controller.js";
import { EmailVerificationService } from "./email-verification.service.js";
import { PasswordResetController } from "./password-reset.controller.js";
import { PasswordResetService } from "./password-reset.service.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";

/**
 * Accounts, sessions, password recovery, email verification and account deletion. SessionService is
 * exported for the global SessionGuard; ThrottleService and EmailTokenService for the later plans;
 * PasswordResetService, EmailVerificationService, AccountDeletionService and BanService for the
 * support panel (rule 12).
 */
@Module({
  imports: [MailModule, PaymentsModule],
  controllers: [
    AuthController,
    PasswordResetController,
    EmailVerificationController,
    AccountController,
  ],
  providers: [
    AuthService,
    BanService,
    DeviceService,
    SessionService,
    ThrottleService,
    EmailTokenService,
    PasswordResetService,
    EmailVerificationService,
    AccountDeletionService,
    AccountExportService,
  ],
  exports: [
    SessionService,
    ThrottleService,
    EmailTokenService,
    PasswordResetService,
    EmailVerificationService,
    AccountDeletionService,
    BanService,
    DeviceService,
  ],
})
export class AuthModule {}
