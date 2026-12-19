import "../load-env.js";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { ADMIN_ROLES, adminRoleSchema, emailSchema, passwordSchema } from "@rastreio/shared";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { hashPassword } from "../auth/password.js";
import { isUniqueViolation } from "../common/db-errors.js";
import * as schema from "../db/schema.js";
import { admins } from "../db/schema.js";
import { AdminCreateError, describeAdminCreateError } from "./admin-create-error.js";

/**
 * Server-only command to create a support panel account (part 12):
 * `pnpm --filter @rastreio/api admin:create --email <email> --role <superadmin|support>`
 * The password is read from standard input (never from argv). The first admin has no actor to
 * record in `admin_actions`, so the command only logs the new id and role to stdout (never the
 * email or password).
 */
async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      email: { type: "string" },
      role: { type: "string" },
    },
    strict: true,
  });
  const email = emailSchema.safeParse(values.email);
  if (!email.success) {
    throw new AdminCreateError("usage: admin:create --email <email> --role <superadmin|support>");
  }
  const role = adminRoleSchema.safeParse(values.role);
  if (!role.success) {
    throw new AdminCreateError(`--role must be one of: ${ADMIN_ROLES.join(", ")}`);
  }
  // Piped or typed until EOF (Ctrl-D on a terminal); the trailing newline is not part of it.
  const password = readFileSync(0, "utf8").replace(/\r?\n$/, "");
  const checked = passwordSchema.safeParse(password);
  if (!checked.success) {
    throw new AdminCreateError("the password on stdin must have 10 to 128 characters");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new AdminCreateError("DATABASE_URL is required");

  const passwordHash = await hashPassword(checked.data);
  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    const db = drizzle(client, { schema, casing: "snake_case" });
    const [created] = await db
      .insert(admins)
      .values({ email: email.data, passwordHash, role: role.data })
      .returning({ id: admins.id, role: admins.role });
    if (!created) throw new AdminCreateError("insert returned no row");
    process.stdout.write(`created admin ${created.id} role=${created.role}\n`);
  } catch (error: unknown) {
    if (isUniqueViolation(error, "admins_email_unique")) {
      throw new AdminCreateError("an admin with this email already exists");
    }
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`admin:create failed: ${describeAdminCreateError(error)}\n`);
  process.exitCode = 1;
});
