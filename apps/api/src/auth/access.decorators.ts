import { SetMetadata } from "@nestjs/common";
import type { UserRole } from "@rastreio/shared";

/**
 * Every route declares who may call it with exactly one of these marks (closed by default):
 * the global SessionGuard refuses a route with none or with more than one.
 */
export const PUBLIC_KEY = "access:public";
export const ANY_ROLE_KEY = "access:any-role";
export const ROLES_KEY = "access:roles";
/** Marks a controller of the support panel: the user SessionGuard skips it (its own guards run). */
export const ADMIN_ROUTE_KEY = "access:admin-route";

/** Support panel controller: authenticated by the admin guards, never by the user session. */
export const AdminRoute = () => SetMetadata(ADMIN_ROUTE_KEY, true);

/** No session needed. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Any logged-in user, whatever the role. */
export const AnyRole = () => SetMetadata(ANY_ROLE_KEY, true);

/** Logged in and with one of `roles`; otherwise 403 forbidden. */
export const Roles = (...roles: [UserRole, ...UserRole[]]) => SetMetadata(ROLES_KEY, roles);
