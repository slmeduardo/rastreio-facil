import { Body, Controller, Get, Header, HttpCode, Ip, Post, UseGuards } from "@nestjs/common";
import {
  type AdminActionsResponse,
  type AdminLoginRequest,
  type AdminLoginResponse,
  type AdminLoginVerifyRequest,
  type AdminMe,
  type AdminVerifyResponse,
  adminLoginRequestSchema,
  adminLoginVerifyRequestSchema,
} from "@rastreio/shared";
import { AdminRoute } from "../auth/access.decorators.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { DatabaseService } from "../db/database.service.js";
import { AdminPublic, AdminRoles } from "./admin-access.decorators.js";
import { AdminActionsService } from "./admin-actions.service.js";
import { AdminAuthService } from "./admin-auth.service.js";
import { AdminIpGuard } from "./admin-ip.guard.js";
import { AdminSessionGuard } from "./admin-session.guard.js";
import { AdminSessionService } from "./admin-session.service.js";
import { type AdminContext, CurrentAdmin } from "./current-admin.decorator.js";

/**
 * Support panel routes (part 12). Every route is under `@AdminRoute()` (the global user SessionGuard
 * skips it), then AdminIpGuard (outside ADMIN_ALLOWED_IPS → 404) and AdminSessionGuard
 * (`x-admin-session`, roles). Every response carries `Cache-Control: no-store`.
 */
@Controller("admin")
@AdminRoute()
@UseGuards(AdminIpGuard, AdminSessionGuard)
export class AdminController {
  constructor(
    private readonly auth: AdminAuthService,
    private readonly sessions: AdminSessionService,
    private readonly actions: AdminActionsService,
    private readonly database: DatabaseService,
  ) {}

  /** Always `200 { challengeId }`, even for unknown email, wrong password or disabled admin. */
  @AdminPublic()
  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  login(
    @Body(new ZodValidationPipe(adminLoginRequestSchema)) body: AdminLoginRequest,
    @Ip() ip: string,
  ): Promise<AdminLoginResponse> {
    return this.auth.login(body, ip);
  }

  /** Exchanges the challenge and emailed code for an admin session token. */
  @AdminPublic()
  @Post("login/verify")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  verify(
    @Body(new ZodValidationPipe(adminLoginVerifyRequestSchema)) body: AdminLoginVerifyRequest,
    @Ip() ip: string,
  ): Promise<AdminVerifyResponse> {
    return this.auth.verify(body.challengeId, body.code, ip);
  }

  /** Deletes the admin session of the `x-admin-session` header and records `logout`. */
  @Post("logout")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  async logout(@CurrentAdmin() admin: AdminContext, @Ip() ip: string): Promise<void> {
    await this.sessions.revoke(admin.sessionId);
    await this.actions.record(this.database.db, {
      adminId: admin.admin.id,
      ip,
      action: "logout",
      targetType: null,
      targetId: null,
      reason: null,
      before: null,
      after: null,
    });
  }

  /** The signed-in admin, with the id used to tell who requested each money request (Part 28). */
  @Get("me")
  @Header("Cache-Control", "no-store")
  me(@CurrentAdmin() admin: AdminContext): AdminMe {
    return { id: admin.admin.id, email: admin.admin.email, role: admin.admin.role };
  }

  /** The latest 100 recorded actions, newest first (superadmin only). */
  @AdminRoles("superadmin")
  @Get("actions")
  @Header("Cache-Control", "no-store")
  async listActions(): Promise<AdminActionsResponse> {
    return { actions: await this.actions.listRecent() };
  }
}
