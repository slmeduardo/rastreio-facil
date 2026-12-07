import { Body, Controller, Get, Header, HttpCode, Ip, Post } from "@nestjs/common";
import {
  type DriverActiveLoad,
  type LinkLoadRequest,
  linkLoadRequestSchema,
} from "@rastreio/shared";
import { Roles } from "../auth/access.decorators.js";
import { type AuthContext, CurrentAuth } from "../auth/current-auth.decorator.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { DriverLoadsService } from "./driver-loads.service.js";

/** The active load of the logged-in driver. No id in the path: nobody else's can be asked for. */
@Controller("driver/load")
@Roles("driver")
export class DriverLoadController {
  constructor(private readonly driverLoads: DriverLoadsService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  async active(@CurrentAuth() auth: AuthContext): Promise<DriverActiveLoad> {
    return { load: await this.driverLoads.active(auth.user.id) };
  }

  /** `404 invalid_code`, `409 driver_has_active_load`, `429` after too many wrong codes. */
  @Post()
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async link(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(linkLoadRequestSchema)) body: LinkLoadRequest,
    @Ip() ip: string,
  ): Promise<DriverActiveLoad> {
    return { load: await this.driverLoads.link(auth.user, body.code, ip) };
  }
}
