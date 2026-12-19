import type { AuthUser } from "@rastreio/shared";
import type { users } from "../db/schema.js";

type UserRow = Pick<
  typeof users.$inferSelect,
  "id" | "name" | "email" | "role" | "emailVerifiedAt" | "notifyByEmail"
>;

/** The single place that turns a `users` row into the `user` of every auth response. */
export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    emailVerified: row.emailVerifiedAt !== null,
    notifyByEmail: row.notifyByEmail,
  };
}
