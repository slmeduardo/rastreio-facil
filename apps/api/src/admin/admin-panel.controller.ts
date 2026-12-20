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
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  type AdminBanResponse,
  type AdminCashReconciliationsResponse,
  type AdminFraudFlagsQuery,
  type AdminFraudFlagsResponse,
  type AdminLoadDetailResponse,
  type AdminLoadPointsResponse,
  type AdminPasswordResetResponse,
  type AdminReasonRequest,
  type AdminReceiptResponse,
  type AdminRevealRequest,
  type AdminRevealResponse,
  type AdminUnbanDeviceResponse,
  type AdminUserDetailResponse,
  type AdminUserSearchRequest,
  type AdminUserSearchResponse,
  type ApiError,
  adminDeviceShortIdSchema,
  adminFraudFlagsQuerySchema,
  adminReasonRequestSchema,
  adminRevealRequestSchema,
  adminUserSearchRequestSchema,
} from "@rastreio/shared";
import { AdminRoute } from "../auth/access.decorators.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { AdminRoles } from "./admin-access.decorators.js";
import { AdminIpGuard } from "./admin-ip.guard.js";
import { AdminPanelService } from "./admin-panel.service.js";
import { AdminSessionGuard } from "./admin-session.guard.js";
import { type AdminContext, CurrentAdmin } from "./current-admin.decorator.js";

const adminUuidPipe = new ParseUUIDPipe({
  exceptionFactory: () => {
    const body: ApiError = { code: "not_found" };
    return new NotFoundException(body);
  },
});

const reasonPipe = new ZodValidationPipe(adminReasonRequestSchema);

/**
 * Support panel data routes (part 12; AC-12.5 to AC-12.7), after login: same `@AdminRoute()` and
 * guards as AdminController. Every response carries `Cache-Control: no-store`; mutating and
 * revealing routes require a non-empty reason (validated by AdminActionsService) and are recorded.
 */
@Controller("admin")
@AdminRoute()
@UseGuards(AdminIpGuard, AdminSessionGuard)
export class AdminPanelController {
  constructor(private readonly panel: AdminPanelService) {}

  /** Search accounts by exact email or id in the body (never the URL); masked, logged, max 20. */
  @Post("users/search")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  searchUsers(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Body(new ZodValidationPipe(adminUserSearchRequestSchema)) body: AdminUserSearchRequest,
  ): Promise<AdminUserSearchResponse> {
    return this.panel.searchUsers(admin.admin.id, ip, body.query);
  }

  /** Account, loads, money, masked payout data, fraud flags and ban info; logs view_user. */
  @Get("users/:id")
  @Header("Cache-Control", "no-store")
  userDetail(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
  ): Promise<AdminUserDetailResponse> {
    return this.panel.userDetail(admin.admin.id, ip, id);
  }

  /** Load, timeline, Pix records, coverage numbers, receipt metadata, edits and flags; logs view_load. */
  @Get("loads/:id")
  @Header("Cache-Control", "no-store")
  loadDetail(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
  ): Promise<AdminLoadDetailResponse> {
    return this.panel.loadDetail(admin.admin.id, ip, id);
  }

  /** Stored points or route summary with a reason; logs view_points. */
  @Post("loads/:id/points")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  loadPoints(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(reasonPipe) body: AdminReasonRequest,
  ): Promise<AdminLoadPointsResponse> {
    return this.panel.viewPoints(admin.admin.id, admin.admin.email, ip, id, body.reason);
  }

  /** Receipt photo and exact position (`410 receipt_expired` after retention) with a reason. */
  @Post("loads/:id/receipt")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  receipt(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(reasonPipe) body: AdminReasonRequest,
  ): Promise<AdminReceiptResponse> {
    return this.panel.viewReceipt(admin.admin.id, admin.admin.email, ip, id, body.reason);
  }

  /** Clear value of one masked field with a reason; throttled, logs reveal_<field> without it. */
  @Post("users/:id/reveal")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  reveal(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(new ZodValidationPipe(adminRevealRequestSchema)) body: AdminRevealRequest,
  ): Promise<AdminRevealResponse> {
    return this.panel.reveal(admin.admin.id, admin.admin.email, ip, id, body.field, body.reason);
  }

  /** Bans an account with a reason, superadmin only; logs ban_user with before/after. */
  @AdminRoles("superadmin")
  @Post("users/:id/ban")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  ban(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(reasonPipe) body: AdminReasonRequest,
  ): Promise<AdminBanResponse> {
    return this.panel.ban(admin.admin.id, ip, id, body.reason);
  }

  /** Releases the CPF and Pix key of a driver with no withdrawals, superadmin only; logs release_cpf. */
  @AdminRoles("superadmin")
  @Post("users/:id/release-cpf")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  releaseCpf(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(reasonPipe) body: AdminReasonRequest,
  ): Promise<void> {
    return this.panel.releaseCpf(admin.admin.id, ip, id, body.reason);
  }

  /** Lifts one device ban of an account with a reason, superadmin only; logs unban_device. */
  @AdminRoles("superadmin")
  @Post("users/:id/devices/:shortId/unban")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  unbanDevice(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Param("shortId", new ZodValidationPipe(adminDeviceShortIdSchema)) shortId: string,
    @Body(reasonPipe) body: AdminReasonRequest,
  ): Promise<AdminUnbanDeviceResponse> {
    return this.panel.unbanDevice(admin.admin.id, ip, id, shortId, body.reason);
  }

  /** Sends the standard reset link through the normal request path; logs send_password_reset. */
  @Post("users/:id/password-reset")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  passwordReset(
    @CurrentAdmin() admin: AdminContext,
    @Ip() ip: string,
    @Param("id", adminUuidPipe) id: string,
    @Body(reasonPipe) body: AdminReasonRequest,
  ): Promise<AdminPasswordResetResponse> {
    return this.panel.sendPasswordReset(admin.admin.id, ip, id, body.reason);
  }

  /** Latest 100 fraud flags, newest first; optional kind filter; user emails masked. */
  @Get("fraud-flags")
  @Header("Cache-Control", "no-store")
  fraudFlags(
    @Query(new ZodValidationPipe(adminFraudFlagsQuerySchema)) query: AdminFraudFlagsQuery,
  ): Promise<AdminFraudFlagsResponse> {
    return this.panel.listFraudFlags(query.kind);
  }

  /** Latest 100 cash reconciliations, newest first. */
  @Get("cash-reconciliations")
  @Header("Cache-Control", "no-store")
  cashReconciliations(): Promise<AdminCashReconciliationsResponse> {
    return this.panel.listCashReconciliations();
  }
}
