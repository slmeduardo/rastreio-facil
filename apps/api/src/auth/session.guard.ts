import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ApiError, UserRole } from "@rastreio/shared";
import { ADMIN_ROUTE_KEY, ANY_ROLE_KEY, PUBLIC_KEY, ROLES_KEY } from "./access.decorators.js";
import type { AuthenticatedRequest } from "./current-auth.decorator.js";
import { DeviceService } from "./device.service.js";
import { readDeviceInfo } from "./device-info.js";
import { SessionService } from "./session.service.js";
import { isWellFormedToken } from "./session-token.js";

const BEARER = /^Bearer (\S+)$/;

function unauthorized(): UnauthorizedException {
  const body: ApiError = { code: "unauthorized" };
  return new UnauthorizedException(body);
}

/** Global guard: closed by default for the session and for the role (decision 4 of plan 0003). */
@Injectable()
export class SessionGuard implements CanActivate {
  private readonly logger = new Logger(SessionGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionService,
    private readonly devices: DeviceService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    // Support panel controllers have their own IP, session and role guards (part 12).
    if (this.reflector.getAllAndOverride<true | undefined>(ADMIN_ROUTE_KEY, targets)) return true;
    const isPublic = this.reflector.getAllAndOverride<true | undefined>(PUBLIC_KEY, targets);
    const anyRole = this.reflector.getAllAndOverride<true | undefined>(ANY_ROLE_KEY, targets);
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, targets);

    const marks = [isPublic, anyRole, roles].filter((mark) => mark !== undefined).length;
    if (marks !== 1) {
      this.logger.error(
        `Route without access metadata: ${context.getClass().name}.${context.getHandler().name}`,
      );
      const body: ApiError = { code: "internal_error" };
      throw new InternalServerErrorException(body);
    }
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    const token = typeof header === "string" ? BEARER.exec(header)?.[1] : undefined;
    if (token === undefined || !isWellFormedToken(token)) throw unauthorized();

    const session = await this.sessions.find(token);
    if (!session) throw unauthorized();
    // A banned account loses its sessions when banned; this is defense in depth.
    if (session.banned) {
      const body: ApiError = { code: "account_banned" };
      throw new ForbiddenException(body);
    }

    // Awaited, so the response only leaves once the new deadline is stored.
    if (session.needsRenewal) await this.sessions.renew(session.sessionId);

    if (roles && !roles.includes(session.user.role)) {
      const body: ApiError = { code: "forbidden" };
      throw new ForbiddenException(body);
    }

    // At most one write per hour per account and installation; a failure never fails the request.
    await this.devices.recordOnRequest(session.user.id, readDeviceInfo(request.headers));

    request.auth = { sessionId: session.sessionId, user: session.user };
    return true;
  }
}
