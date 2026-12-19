import { Body, Controller, Header, Headers, HttpCode, Ip, Post } from "@nestjs/common";
import {
  type AuthResponse,
  type PasswordResetConfirm,
  type PasswordResetRequest,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
} from "@rastreio/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { Public } from "./access.decorators.js";
import { readDeviceInfo } from "./device-info.js";
import { PasswordResetService } from "./password-reset.service.js";

/**
 * Password recovery by email (plan 0005). Like every `/auth` route, `Cache-Control: no-store`;
 * `@Ip()` follows `TRUST_PROXY` (app-setup.ts).
 */
@Controller("auth/password-reset")
export class PasswordResetController {
  constructor(private readonly passwordReset: PasswordResetService) {}

  /** Always `202` with no body, whether the account exists or not. */
  @Public()
  @Post("request")
  @HttpCode(202)
  @Header("Cache-Control", "no-store")
  async request(
    @Body(new ZodValidationPipe(passwordResetRequestSchema)) body: PasswordResetRequest,
    @Ip() ip: string,
  ): Promise<void> {
    await this.passwordReset.request(body, ip);
  }

  /** The new password and a new session; every other session is revoked. */
  @Public()
  @Post("confirm")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  confirm(
    @Body(new ZodValidationPipe(passwordResetConfirmSchema)) body: PasswordResetConfirm,
    @Ip() ip: string,
    @Headers() headers: Record<string, string | string[] | undefined>,
  ): Promise<AuthResponse> {
    return this.passwordReset.confirm(body, ip, readDeviceInfo(headers));
  }
}
