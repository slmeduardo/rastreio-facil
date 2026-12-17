import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module.js";
import { LoadPaymentsService } from "./load-payments.service.js";
import { LoadsController } from "./loads.controller.js";
import { LoadsService } from "./loads.service.js";

/** Loads: owns their state; moves money only through payments/ (direction `loads → payments`). */
@Module({
  imports: [PaymentsModule],
  controllers: [LoadsController],
  providers: [LoadsService, LoadPaymentsService],
})
export class LoadsModule {}
