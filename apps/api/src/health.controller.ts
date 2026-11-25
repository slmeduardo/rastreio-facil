import { Controller, Get } from "@nestjs/common";
import { RULES } from "@rastreio/shared";

@Controller("health")
export class HealthController {
  @Get()
  check() {
    // Returns a shared constant too, proving the monorepo wiring works end to end.
    return { status: "ok", loadPriceCents: RULES.LOAD_PRICE_CENTS };
  }
}
