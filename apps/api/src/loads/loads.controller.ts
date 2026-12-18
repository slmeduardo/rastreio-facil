import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Res,
} from "@nestjs/common";
import {
  type ApiError,
  type CreateLoadRequest,
  createLoadRequestSchema,
  type EditLoadAddressesRequest,
  editLoadAddressesRequestSchema,
  type Load,
  type LoadList,
  type LoadQuote,
  type LoadReceipt,
  type LoadTracking,
} from "@rastreio/shared";
import { Roles } from "../auth/access.decorators.js";
import { type AuthContext, CurrentAuth } from "../auth/current-auth.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { DriverSwapService } from "./driver-swap.service.js";
import { LoadAddressEditsService } from "./load-address-edits.service.js";
import { LoadClosingService } from "./load-closing.service.js";
import { LoadPaymentsService } from "./load-payments.service.js";
import { LoadsService } from "./loads.service.js";
import { TrackingService } from "./tracking.service.js";

export const loadIdPipe = new ParseUUIDPipe({
  exceptionFactory: () => {
    const body: ApiError = { code: "not_found" };
    return new NotFoundException(body);
  },
});

/** The loads of the logged-in shipper. */
@Controller("loads")
@Roles("shipper")
export class LoadsController {
  constructor(
    private readonly loads: LoadsService,
    private readonly payments: LoadPaymentsService,
    private readonly tracking: TrackingService,
    private readonly closing: LoadClosingService,
    private readonly swaps: DriverSwapService,
    private readonly addresses: LoadAddressEditsService,
  ) {}

  /** What the app shows before the shipper pays. */
  @Get("quote")
  @Header("Cache-Control", "no-store")
  quote(@CurrentAuth() auth: AuthContext): Promise<LoadQuote> {
    return this.payments.quote(auth.user.id);
  }

  /**
   * `201`, or `200` for a repeated `requestId`. `409 quote_changed`, `409 too_many_pending_loads`,
   * `503 pix_unavailable`.
   */
  @Post()
  @Header("Cache-Control", "no-store")
  async create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(createLoadRequestSchema)) body: CreateLoadRequest,
    @Res({ passthrough: true }) reply: { status(code: number): unknown },
  ): Promise<Load> {
    const { loadId, created } = await this.payments.create(auth.user.id, body);
    reply.status(created ? 201 : 200);
    return this.loads.get(auth.user.id, loadId);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  async list(@CurrentAuth() auth: AuthContext): Promise<LoadList> {
    return { loads: await this.loads.list(auth.user.id) };
  }

  @Get(":id")
  @Header("Cache-Control", "no-store")
  get(@CurrentAuth() auth: AuthContext, @Param("id", loadIdPipe) id: string): Promise<Load> {
    return this.loads.get(auth.user.id, id);
  }

  /** `404` for another account's load, an open one and one without a receipt. */
  @Get(":id/receipt")
  @Header("Cache-Control", "no-store")
  receipt(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<LoadReceipt> {
    return this.loads.receipt(auth.user.id, id);
  }

  /** `404` for another account's load and outside tracking. */
  @Get(":id/tracking")
  @Header("Cache-Control", "no-store")
  track(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<LoadTracking> {
    return this.tracking.view(auth.user.id, id);
  }

  /**
   * The shipper confirms the delivery (section 6.4). `404` for another account's load,
   * `409 load_not_closable` outside tracking. Repeating it changes nothing.
   */
  @Post(":id/close")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async close(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<Load> {
    await this.closing.byShipper(auth.user.id, id);
    return this.loads.get(auth.user.id, id);
  }

  /**
   * `404` for another account's load, `400 invalid_body`, `409 addresses_locked` outside
   * `paid`/`linked` and `409 address_edits_exhausted` after 2 corrections.
   */
  @Patch(":id/addresses")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async editAddresses(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
    @Body(new ZodValidationPipe(editLoadAddressesRequestSchema))
    body: EditLoadAddressesRequest,
  ): Promise<Load> {
    await this.addresses.byShipper(auth.user.id, id, body);
    return this.loads.get(auth.user.id, id);
  }

  /** `404` for another account's load, `409 swap_not_allowed`. */
  @Post(":id/release-driver")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async releaseDriver(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<Load> {
    await this.swaps.byShipper(auth.user.id, id);
    return this.loads.get(auth.user.id, id);
  }

  /** `404` for another account's load, `409 load_not_cancellable` once tracked or unpaid. */
  @Post(":id/cancel")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async cancel(
    @CurrentAuth() auth: AuthContext,
    @Param("id", loadIdPipe) id: string,
  ): Promise<Load> {
    await this.payments.cancel(auth.user.id, id);
    return this.loads.get(auth.user.id, id);
  }
}
