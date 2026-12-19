import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { AdminRole, ApiError } from "@rastreio/shared";
import { isWellFormedToken } from "../auth/session-token.js";
import { ADMIN_PUBLIC_KEY, ADMIN_ROLES_KEY } from "./admin-access.decorators.js";
import { AdminSessionService } from "./admin-session.service.js";
import type { AdminAuthenticatedRequest } from "./current-admin.decorator.js";

function unauthorized(): UnauthorizedException {
  const body: ApiError = { code: "unauthorized" };
  return new UnauthorizedException(body);
}

/**
 * Admin authentication (part 12), separate from the user SessionGuard: reads the raw `x-admin-session`
 * header, checks the admin_sessions row (idle 30 min, absolute 8 h, active admin), renews
 * `last_seen_at` and enforces `@AdminRoles`. `@AdminPublic()` routes skip the session.
 */
@Injectable()
export class AdminSessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: AdminSessionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<true | undefined>(ADMIN_PUBLIC_KEY, targets)) return true;

    const request = context.switchToHttp().getRequest<AdminAuthenticatedRequest>();
    const header = request.headers["x-admin-session"];
    const token = typeof header === "string" ? header : undefined;
    if (token === undefined || !isWellFormedToken(token)) throw unauthorized();

    const session = await this.sessions.find(token);
    if (!session) throw unauthorized();

    const roles = this.reflector.getAllAndOverride<AdminRole[] | undefined>(
      ADMIN_ROLES_KEY,
      targets,
    );
    if (roles && !roles.includes(session.admin.role)) {
      const body: ApiError = { code: "admin_forbidden" };
      throw new ForbiddenException(body);
    }

    await this.sessions.touch(session.sessionId);
    request.admin = { sessionId: session.sessionId, admin: session.admin };
    return true;
  }
}
