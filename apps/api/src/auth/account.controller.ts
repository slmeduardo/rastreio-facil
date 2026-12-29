import { Body, Controller, Get, Header, HttpCode, Ip, Patch, Post } from "@nestjs/common";
import {
  type AccountDeletionRequest,
  type AccountExport,
  type AuthUser,
  accountDeletionRequestSchema,
  type UpdateNotificationPreferenceRequest,
  updateNotificationPreferenceRequestSchema,
} from "@rastreio/shared";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { AnyRole } from "./access.decorators.js";
import { AccountDeletionService } from "./account-deletion.service.js";
import { AccountExportService } from "./account-export.service.js";
import { AuthService } from "./auth.service.js";
import { type AuthContext, CurrentAuth } from "./current-auth.decorator.js";

/**
 * The account of the session (plan 0008). `POST` and not `DELETE`: the password goes in a JSON body,
 * which a `DELETE` does not carry reliably (RFC 9110, 9.3.5). Like every `/auth` route,
 * `Cache-Control: no-store` and the body is never logged; `@Ip()` follows `TRUST_PROXY`.
 */
@Controller("auth/account")
export class AccountController {
  constructor(
    private readonly accountDeletion: AccountDeletionService,
    private readonly accountExport: AccountExportService,
    private readonly auth: AuthService,
  ) {}

  /**
   * Deletes the account of the session with its current password: `204` with no body, and every
   * session is gone. `403 invalid_credentials` for a wrong password (the app stays logged in),
   * `409 active_load` with the `loadStatus` that blocks it, `409 withdrawal_pending`, `409
   * wallet_balance` with the driver balance, `409 balance_not_acknowledged`, `429` past the limit.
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

  /**
   * Everything the account holds about itself (rule 13). Any signed-in role; `429` past 5 exports in
   * an hour for the account.
   */
  @AnyRole()
  @Get("export")
  @Header("Cache-Control", "no-store")
  export(@CurrentAuth() auth: AuthContext): Promise<AccountExport> {
    return this.accountExport.export(auth.user);
  }

  /**
   * E-mail notifications preference (part 08): `200` with the updated `AuthUser`. Any signed-in
   * role; `400 invalid_body` for a body outside `{ notifyByEmail: boolean }`.
   */
  @AnyRole()
  @Patch("notifications")
  @Header("Cache-Control", "no-store")
  updateNotifications(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(updateNotificationPreferenceRequestSchema))
    body: UpdateNotificationPreferenceRequest,
  ): Promise<AuthUser> {
    return this.auth.updateNotifications(auth.user.id, body);
  }
}
