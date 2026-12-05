import { Body, Controller, Header, HttpCode, Ip, Post } from "@nestjs/common";
import { type EmailVerificationConfirm, emailVerificationConfirmSchema } from "@rastreio/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { Public, Roles } from "./access.decorators.js";
import { type AuthContext, CurrentAuth } from "./current-auth.decorator.js";
import { EmailVerificationService } from "./email-verification.service.js";

/**
 * Email verification by link (plan 0006). Like every `/auth` route, `Cache-Control: no-store`;
 * `@Ip()` follows `TRUST_PROXY` (app-setup.ts).
 */
@Controller("auth/email-verification")
export class EmailVerificationController {
  constructor(private readonly emailVerification: EmailVerificationService) {}

  /**
   * Sends the link to the session's own email; `202` with no body, also when the account is already
   * verified. Drivers only: only drivers withdraw (rule 4.5).
   */
  @Roles("driver")
  @Post("request")
  @HttpCode(202)
  @Header("Cache-Control", "no-store")
  async request(@CurrentAuth() auth: AuthContext, @Ip() ip: string): Promise<void> {
    await this.emailVerification.request(auth.user, ip);
  }

  /** Public: the token is the credential. `204`; `/auth/me` then shows `emailVerified: true`. */
  @Public()
  @Post("confirm")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async confirm(
    @Body(new ZodValidationPipe(emailVerificationConfirmSchema)) body: EmailVerificationConfirm,
    @Ip() ip: string,
  ): Promise<void> {
    await this.emailVerification.confirm(body, ip);
  }
}
