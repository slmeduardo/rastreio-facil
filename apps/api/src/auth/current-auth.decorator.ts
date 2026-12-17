import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { AuthUser } from "@rastreio/shared";

/** What the SessionGuard puts on the request of an authenticated route. */
export interface AuthContext {
  sessionId: string;
  user: AuthUser;
}

export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  auth?: AuthContext;
}

/** The logged-in user and session. Only valid on `@AnyRole()` and `@Roles()` routes. */
export const CurrentAuth = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const auth = context.switchToHttp().getRequest<AuthenticatedRequest>().auth;
  if (!auth) {
    throw new Error("CurrentAuth used on a route without a session");
  }
  return auth;
});
