import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { EmailTokenService } from "./email-token.service.js";
import { PasswordResetController } from "./password-reset.controller.js";
import { PasswordResetService } from "./password-reset.service.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";

/**
 * Accounts, sessions and password recovery. SessionService is exported for the global
 * SessionGuard; ThrottleService and EmailTokenService for the later plans (email verification,
 * account deletion); PasswordResetService for the support panel (rule 12).
 */
@Module({
  imports: [MailModule],
  controllers: [AuthController, PasswordResetController],
  providers: [
    AuthService,
    SessionService,
    ThrottleService,
    EmailTokenService,
    PasswordResetService,
  ],
  exports: [SessionService, ThrottleService, EmailTokenService, PasswordResetService],
})
export class AuthModule {}
