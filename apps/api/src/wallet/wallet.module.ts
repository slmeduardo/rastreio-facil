import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { WalletController } from "./wallet.controller.js";
import { WalletService } from "./wallet.service.js";

/** The driver wallet and withdrawals (plan 0030). */
@Module({
  imports: [AuthModule, PaymentsModule],
  controllers: [WalletController],
  providers: [WalletService],
  exports: [WalletService],
})
export class WalletModule {}
