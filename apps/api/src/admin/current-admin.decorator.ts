import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { AdminRole } from "@rastreio/shared";

/** The signed-in admin and session put on the request by AdminSessionGuard. */
export interface AdminContext {
  sessionId: string;
  admin: {
    id: string;
    email: string;
    role: AdminRole;
  };
}

export interface AdminAuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  admin?: AdminContext;
}

/** The admin of the x-admin-session header. Only valid on authenticated admin routes. */
export const CurrentAdmin = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const admin = context.switchToHttp().getRequest<AdminAuthenticatedRequest>().admin;
  if (!admin) {
    throw new Error("CurrentAdmin used on a route without an admin session");
  }
  return admin;
});
