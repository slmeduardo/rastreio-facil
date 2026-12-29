import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Ip,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from "@nestjs/common";
import {
  type ApiError,
  type CreateMoneyRequest,
  createMoneyRequestSchema,
  type DecideMoneyRequest,
  decideMoneyRequestSchema,
  type MoneyRequest,
  type MoneyRequestListResponse,
  type ReasonRequiredRequest,
  reasonRequiredSchema,
} from "@rastreio/shared";
import { z } from "zod";
import { AdminRoute } from "../auth/access.decorators.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { AdminRoles } from "./admin-access.decorators.js";
import { AdminIpGuard } from "./admin-ip.guard.js";
import { AdminSessionGuard } from "./admin-session.guard.js";
import { type AdminContext, CurrentAdmin } from "./current-admin.decorator.js";
import { MoneyRequestsService } from "./money-requests.service.js";

const adminUuidPipe = new ParseUUIDPipe({
  exceptionFactory: () => {
    const body: ApiError = { code: "not_found" };
    return new NotFoundException(body);
  },
});

const decidePipe = new ZodValidationPipe(
  z.preprocess((value) => value ?? {}, decideMoneyRequestSchema),
);
const reasonRequiredPipe = new ZodValidationPipe(reasonRequiredSchema);

/**
 * Money requests of the support panel (part 28; ADR 0043), all superadmin only, behind the admin
 * IP and session guards. Every route requires the target to be checked by the database; a
 * provider refusal answers `502 provider_unavailable` with the request marked `failed`, while an
 * unavailable provider leaves the request pending for an idempotent retry.
 */
@Controller("admin/money-requests")
@AdminRoute()
@AdminRoles("superadmin")
@UseGuards(AdminIpGuard, AdminSessionGuard)
export class MoneyRequestsController {
  constructor(private readonly requests: MoneyRequestsService) {}

  /** Requests a money action; the database validates the target, computes the amount and sets notBefore. */
  @Post()
  @HttpCode(201)
  @Header("Cache-Control", "no-store")
  create(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Body(new ZodValidationPipe(createMoneyRequestSchema)) body: CreateMoneyRequest,
  ): Promise<MoneyRequest> {
    return this.requests.create(admin.admin.id, ip, body);
  }

  /** Pending requests first, then the newest 100, plus the active superadmin count. */
  @Get()
  @Header("Cache-Control", "no-store")
  list(): Promise<MoneyRequestListResponse> {
    return this.requests.list();
  }

  /** Another superadmin approves and executes the request; the reason is optional. */
  @Post(":id/approve")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  approve(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(decidePipe) body: DecideMoneyRequest,
  ): Promise<MoneyRequest> {
    return this.requests.approve(admin.admin.id, ip, id, body);
  }

  /** Another superadmin refuses the request with a mandatory reason. */
  @Post(":id/reject")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  reject(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(reasonRequiredPipe) body: ReasonRequiredRequest,
  ): Promise<MoneyRequest> {
    return this.requests.reject(admin.admin.id, ip, id, body);
  }

  /** Any superadmin cancels a pending request with a mandatory reason. */
  @Post(":id/cancel")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  cancel(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(reasonRequiredPipe) body: ReasonRequiredRequest,
  ): Promise<MoneyRequest> {
    return this.requests.cancel(admin.admin.id, ip, id, body);
  }

  /** The author executes the request after its 24 h wait (single active superadmin). */
  @Post(":id/execute")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  execute(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
  ): Promise<MoneyRequest> {
    return this.requests.execute(admin.admin.id, ip, id);
  }
}
