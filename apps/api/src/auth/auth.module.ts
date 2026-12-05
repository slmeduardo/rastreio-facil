import { Module } from "@nestjs/common";
import { MailModule } from "../mail/mail.module.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { EmailTokenService } from "./email-token.service.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";

/**
 * Accounts and sessions. SessionService is exported for the global SessionGuard; ThrottleService
 * and EmailTokenService for the later plans (email verification, account deletion).
 */
@Module({
  imports: [MailModule],
  controllers: [AuthController],
  providers: [AuthService, SessionService, ThrottleService, EmailTokenService],
  exports: [SessionService, ThrottleService, EmailTokenService],
})
export class AuthModule {}
