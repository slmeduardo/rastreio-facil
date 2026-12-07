import { Body, Controller, Header, HttpCode, Ip, Post } from "@nestjs/common";
import { type AccountDeletionRequest, accountDeletionRequestSchema } from "@rastreio/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { AnyRole } from "./access.decorators.js";
import { AccountDeletionService } from "./account-deletion.service.js";
import { type AuthContext, CurrentAuth } from "./current-auth.decorator.js";

/**
 * The account of the session (plan 0008). `POST` and not `DELETE`: the password goes in a JSON body,
 * which a `DELETE` does not carry reliably (RFC 9110, 9.3.5). Like every `/auth` route,
 * `Cache-Control: no-store` and the body is never logged; `@Ip()` follows `TRUST_PROXY`.
 */
@Controller("auth/account")
export class AccountController {
  constructor(private readonly accountDeletion: AccountDeletionService) {}

  /**
   * Deletes the account of the session with its current password: `204` with no body, and every
   * session is gone. `403 invalid_credentials` for a wrong password (the app stays logged in),
   * `409 active_load` with the `loadStatus` that blocks it, `409 balance_not_acknowledged`, `429` past the limit.
   */
  @AnyRole()
  @Post("delete")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async delete(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(accountDeletionRequestSchema)) body: AccountDeletionRequest,
    @Ip() ip: string,
  ): Promise<void> {
    await this.accountDeletion.delete(auth.user, body, ip);
  }
}
