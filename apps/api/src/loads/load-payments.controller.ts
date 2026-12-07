import {
  BadRequestException,
  Controller,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import type { ApiError } from "@rastreio/shared";
import { Public } from "../auth/access.decorators.js";
import { PixWebhookSignatureError } from "../payments/pix-errors.js";
import type { PixWebhookRequest } from "../payments/pix-provider.js";
import { PIX_WEBHOOK_PATH } from "../payments/pix-webhook-body.js";
import { LoadPaymentsService } from "./load-payments.service.js";

/** Notices of the Pix provider, authenticated by their signature. */
@Controller()
export class LoadPaymentsController {
  constructor(private readonly payments: LoadPaymentsService) {}

  /** `204`; `401` for a bad signature, with no detail; `5xx` asks for a redelivery. */
  @Post(PIX_WEBHOOK_PATH)
  @Public()
  @HttpCode(204)
  async webhook(
    @Req() request: { rawBody?: Buffer; headers: PixWebhookRequest["headers"] },
  ): Promise<void> {
    const { rawBody, headers } = request;
    if (!rawBody) {
      const body: ApiError = { code: "bad_request" };
      throw new BadRequestException(body);
    }
    try {
      await this.payments.handleWebhook({ rawBody, headers });
    } catch (error: unknown) {
      if (!(error instanceof PixWebhookSignatureError)) throw error;
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
  }
}
