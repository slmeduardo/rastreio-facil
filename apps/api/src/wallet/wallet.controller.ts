import { Body, Controller, Get, Header, HttpCode, Ip, Post } from "@nestjs/common";
import {
  setPixKeyRequestSchema,
  type Wallet,
  type WithdrawalRequest,
  withdrawalRequestSchema,
} from "@rastreio/shared";
import type { z } from "zod";
import { Roles } from "../auth/access.decorators.js";
import { type AuthContext, CurrentAuth } from "../auth/current-auth.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { WalletService } from "./wallet.service.js";

/** The wallet of the logged-in driver. No id in the path: nobody else's can be asked for. */
@Controller("driver/wallet")
@Roles("driver")
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async read(@CurrentAuth() auth: AuthContext): Promise<Wallet> {
    return this.wallet.read(auth.user.id);
  }

  /**
   * `403 invalid_credentials` / `account_banned`, `409 cpf_banned` / `cpf_in_use` / `cpf_locked` /
   * `withdrawal_pending`, `429`.
   */
  @Post("pix-key")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async setPixKey(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(setPixKeyRequestSchema))
    body: z.output<typeof setPixKeyRequestSchema>,
    @Ip() ip: string,
  ): Promise<Wallet> {
    await this.wallet.setPixKey(auth.user, body, ip);
    return this.wallet.read(auth.user.id);
  }

  /**
   * `503 withdrawals_paused`; `403 account_banned`; `409 cpf_banned` / `email_not_verified` /
   * `pix_key_required` / `withdrawal_blocked` / `quote_changed` / `withdrawal_pending` /
   * `insufficient_balance` / `closing_amount_mismatch`.
   */
  @Post("withdrawals")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async withdraw(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(withdrawalRequestSchema)) body: WithdrawalRequest,
  ): Promise<Wallet> {
    await this.wallet.withdraw(auth.user.id, body);
    return this.wallet.read(auth.user.id);
  }
}
