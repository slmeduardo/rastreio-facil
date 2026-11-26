import { ServiceUnavailableException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { describe, expect, it } from "vitest";
import { DatabaseService } from "../db/database.service.js";
import { HealthController } from "./health.controller.js";

async function createController(healthy: boolean) {
  const moduleRef = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [{ provide: DatabaseService, useValue: { isHealthy: async () => healthy } }],
  }).compile();
  return moduleRef.get(HealthController);
}

describe("HealthController", () => {
  it("reports ok when the database answers", async () => {
    const controller = await createController(true);
    await expect(controller.check()).resolves.toEqual({ status: "ok", database: "up" });
  });

  it("returns 503 when the database is down", async () => {
    const controller = await createController(false);
    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
