import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { Public } from "../auth/access.decorators.js";
import { DatabaseService } from "../db/database.service.js";

@Controller("health")
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Public()
  @Get()
  async check() {
    if (!(await this.database.isHealthy())) {
      throw new ServiceUnavailableException({ code: "service_unavailable" });
    }
    return { status: "ok", database: "up" };
  }
}
