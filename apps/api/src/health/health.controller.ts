import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { DatabaseService } from "../db/database.service.js";

@Controller("health")
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  async check() {
    if (!(await this.database.isHealthy())) {
      throw new ServiceUnavailableException({ code: "service_unavailable" });
    }
    return { status: "ok", database: "up" };
  }
}
