import { Module } from "@nestjs/common";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { SessionService } from "./session.service.js";
import { ThrottleService } from "./throttle.service.js";

/**
 * Accounts and sessions. SessionService is exported for the global SessionGuard; ThrottleService
 * for the later plans (password reset, account deletion).
 */
@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionService, ThrottleService],
  exports: [SessionService, ThrottleService],
})
export class AuthModule {}
