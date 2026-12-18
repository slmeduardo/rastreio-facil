import { Body, Controller, Header, HttpCode, Ip, Param, Post } from "@nestjs/common";
import {
  type DriverActiveLoad,
  type ReceiptRequest,
  receiptRequestSchema,
  type SendPointsRequest,
  type SendPointsResponse,
  type StartTrackingRequest,
  sendPointsRequestSchema,
  startTrackingRequestSchema,
} from "@rastreio/shared";
import { Roles } from "../auth/access.decorators.js";
import { type AuthContext, CurrentAuth } from "../auth/current-auth.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { DriverLoadsService } from "./driver-loads.service.js";
import { DriverSwapService } from "./driver-swap.service.js";
import { LoadClosingService } from "./load-closing.service.js";
import { loadIdPipe } from "./loads.controller.js";
import { TrackingService } from "./tracking.service.js";

/**
 * The id is in the path so a queue of an earlier load can never land on the current one. A load of
 * another driver is `404`.
 */
@Controller("driver/loads/:id")
@Roles("driver")
export class DriverTrackingController {
  constructor(
    private readonly tracking: TrackingService,
    private readonly closing: LoadClosingService,
    private readonly swaps: DriverSwapService,
    private readonly driverLoads: DriverLoadsService,
  ) {}

  /**
   * The receipt photo, which closes the load (section 6.4). `404` unless it is this driver's tracked
   * load, `400 invalid_receipt`, `409 receipt_too_far`, `413`. Repeating it changes nothing.
   */
  @Post("receipt")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  receipt(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
    @Body(new ZodValidationPipe(receiptRequestSchema)) body: ReceiptRequest,
  ): Promise<DriverActiveLoad> {
    return this.closing.byReceipt(auth.user.id, id, body);
  }

  /**
   * The phone has nothing else to send for a load the shipper closed: the outcome is decided.
   * `404`, `409 load_not_closable`. Repeating it changes nothing.
   */
  @Post("sync-complete")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  syncComplete(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<DriverActiveLoad> {
    return this.closing.bySync(auth.user.id, id);
  }

  /**
   * The driver interrupts a trip in progress (rule 5.7, decision 0053): the load ends now as
   * `unproven_delivery`. `404` unless this driver's load, `409 not_tracking` outside tracking or
   * after the shipper closed it. Repeating it changes nothing.
   */
  @Post("interrupt")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  interrupt(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<DriverActiveLoad> {
    return this.closing.byDriverInterrupt(auth.user.id, id);
  }

  /** `404` unless this driver's load, `409 swap_not_allowed` once tracked (rule 5.6). */
  @Post("withdraw")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async withdraw(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<DriverActiveLoad> {
    await this.swaps.byDriver(auth.user.id, id);
    return this.driverLoads.current(auth.user.id);
  }

  /** `404`, `409 consent_outdated`. */
  @Post("tracking")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async start(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
    @Body(new ZodValidationPipe(startTrackingRequestSchema)) body: StartTrackingRequest,
  ): Promise<DriverActiveLoad> {
    return { load: await this.tracking.start(auth.user.id, id, body.consentVersion) };
  }

  /** `404` unless this driver's load is in tracking, `413`, `429`. */
  @Post("points")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  points(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
    @Body(new ZodValidationPipe(sendPointsRequestSchema)) body: SendPointsRequest,
    @Ip() ip: string,
  ): Promise<SendPointsResponse> {
    return this.tracking.addPoints(auth.user, id, body.points, ip);
  }
}
