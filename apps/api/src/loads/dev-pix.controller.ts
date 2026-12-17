import { Controller, HttpCode, NotFoundException, Param, Post } from "@nestjs/common";
import type { ApiError } from "@rastreio/shared";
import { Roles } from "../auth/access.decorators.js";
import { type AuthContext, CurrentAuth } from "../auth/current-auth.decorator.js";
import { FakePixProvider } from "../payments/fake-pix-provider.js";
import { PixChargesService } from "../payments/pix-charges.service.js";
import { PixProvider } from "../payments/pix-provider.js";
import { LoadPaymentsService } from "./load-payments.service.js";
import { loadIdPipe } from "./loads.controller.js";
import { LoadsService } from "./loads.service.js";

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

/** Local development and tests only: see DevPixModule. */
@Controller("dev/pix")
@Roles("shipper")
export class DevPixController {
  constructor(
    private readonly provider: PixProvider,
    private readonly charges: PixChargesService,
    private readonly loads: LoadsService,
    private readonly payments: LoadPaymentsService,
  ) {}

  /**
   * Pays the Pix of the shipper's own load in the simulator and delivers its signed notice to the
   * same service as the real webhook. On an expired load it is a late payment; on a paid one, a
   * duplicate.
   */
  @Post("loads/:id/pay")
  @HttpCode(204)
  async pay(@CurrentAuth() auth: AuthContext, @Param("id", loadIdPipe) id: string): Promise<void> {
    if (!(this.provider instanceof FakePixProvider)) throw notFound();
    await this.loads.get(auth.user.id, id);
    const providerChargeId = await this.charges.providerChargeIdOfLoad(id);
    const notice = providerChargeId ? this.provider.pay(providerChargeId) : undefined;
    // No Pix for this load, or the simulator restarted and forgot it.
    if (!notice) throw notFound();
    await this.payments.handleWebhook(notice);
  }
}
