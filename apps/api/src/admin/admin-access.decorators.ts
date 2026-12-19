import { SetMetadata } from "@nestjs/common";
import type { AdminRole } from "@rastreio/shared";

/** Marks an admin route that needs no admin session (login and login/verify). */
export const ADMIN_PUBLIC_KEY = "admin:public";
/** Roles allowed on an admin route; a missing mark allows any admin role. */
export const ADMIN_ROLES_KEY = "admin:roles";

export const AdminPublic = () => SetMetadata(ADMIN_PUBLIC_KEY, true);

/** Admin session required and one of `roles`; otherwise 403 `{ code: "admin_forbidden" }`. */
export const AdminRoles = (...roles: [AdminRole, ...AdminRole[]]) =>
  SetMetadata(ADMIN_ROLES_KEY, roles);
