import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { EmailTokenService } from "./email-token.service.js";
import { EmailVerificationController } from "./email-verification.controller.js";
import { EmailVerificationService } from "./email-verification.service.js";
import { PasswordResetController } from "./password-reset.controller.js";
import { PasswordResetService } from "./password-reset.service.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";

/**
 * Accounts, sessions, password recovery and email verification. SessionService is exported for the
 * global SessionGuard; ThrottleService and EmailTokenService for the later plans (account
 * deletion); PasswordResetService and EmailVerificationService for the support panel (rule 12).
 */
@Module({
  imports: [MailModule],
  controllers: [AuthController, PasswordResetController, EmailVerificationController],
  providers: [
    AuthService,
    SessionService,
    ThrottleService,
    EmailTokenService,
    PasswordResetService,
    EmailVerificationService,
  ],
  exports: [
    SessionService,
    ThrottleService,
    EmailTokenService,
    PasswordResetService,
    EmailVerificationService,
  ],
})
export class AuthModule {}
