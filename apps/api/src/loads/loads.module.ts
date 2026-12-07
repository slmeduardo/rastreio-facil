import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { DriverLoadController } from "./driver-load.controller.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { DriverTrackingController } from "./driver-tracking.controller.js";
import { LoadPaymentsController } from "./load-payments.controller.js";
import { LoadPaymentsService } from "./load-payments.service.js";
import { LoadsController } from "./loads.controller.js";
import { LoadsService } from "./loads.service.js";
import { TrackingService } from "./tracking.service.js";

/** Loads: owns their state; moves money only through payments/ (direction `loads → payments`). */
@Module({
  imports: [AuthModule, PaymentsModule],
  controllers: [
    LoadsController,
    LoadPaymentsController,
    DriverLoadController,
    DriverTrackingController,
  ],
  providers: [LoadsService, LoadPaymentsService, DriverLoadsService, TrackingService],
  exports: [LoadsService, LoadPaymentsService],
})
export class LoadsModule {}
