import { Controller, Get, Header } from "@nestjs/common";
import type { ShipperCredits } from "@rastreio/shared";
import { Roles } from "../auth/access.decorators.js";
import { type AuthContext, CurrentAuth } from "../auth/current-auth.decorator.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";

/** Credit balance and movements of the logged-in shipper. No id in the path: nobody else's. */
@Controller("credits")
@Roles("shipper")
export class CreditsController {
  constructor(private readonly credit: ShipperCreditService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  read(@CurrentAuth() auth: AuthContext): Promise<ShipperCredits> {
    return this.credit.credits(auth.user.id);
  }
}
