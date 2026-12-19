import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/**
 * Production migrator (part 16): `node dist/db/migrate.js`, reading the table owner's URL from
 * `MIGRATION_DATABASE_URL`. Drizzle Kit stays a devDependency; this uses the runtime migrator and
 * the `drizzle/` folder copied next to `dist/` in the image. The error messages never echo the URL
 * (it carries the owner's password).
 */
export const MIGRATION_DATABASE_URL_REQUIRED =
  "MIGRATION_DATABASE_URL is required (postgres:// URL of the table owner)";
export const MIGRATION_DATABASE_URL_INVALID =
  "MIGRATION_DATABASE_URL must be a postgres:// or postgresql:// URL";

/** `dist/db/migrate.js` -> `../../drizzle`; inside the image `/app/dist/db/migrate.js` -> `/app/drizzle`. */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../../drizzle", import.meta.url));

/** Validates the owner URL without ever including its value in an error. */
export function readMigrationDatabaseUrl(
  raw: string | undefined = process.env.MIGRATION_DATABASE_URL,
): string {
  if (raw === undefined || raw.trim() === "") {
    throw new Error(MIGRATION_DATABASE_URL_REQUIRED);
  }
  const url = URL.parse(raw);
  if (url === null || (url.protocol !== "postgres:" && url.protocol !== "postgresql:")) {
    throw new Error(MIGRATION_DATABASE_URL_INVALID);
  }
  // Return what URL parsed, not `raw`: postgres.js parses some inputs differently.
  return url.href;
}

/** Applies every pending migration and always closes the connection, even on failure. */
export async function runMigrations(
  databaseUrl: string = readMigrationDatabaseUrl(),
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    await client.end();
  }
}

const DATABASE_URL_PATTERN = /postgres(?:ql)?:\/\/[^\s"'`]+/gi;

/** Never let a connection URL (it carries a password) reach the log. */
export function redactDatabaseUrls(text: string): string {
  return text.replace(DATABASE_URL_PATTERN, "postgres://[redacted]");
}

type ErrorFields = { message?: unknown; code?: unknown; cause?: unknown };

/**
 * Drizzle wraps the driver error in "Failed query: ..." and hides the real cause. Report both
 * messages and the driver's SQLSTATE/code, never the URL (`postgres://` substrings are redacted).
 */
export function formatMigrationError(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  for (let depth = 0; depth < 8; depth += 1) {
    if (typeof current !== "object" || current === null || seen.has(current)) break;
    seen.add(current);
    const fields = current as ErrorFields;
    const message = typeof fields.message === "string" ? fields.message.trim() : "";
    const code =
      typeof fields.code === "string" && fields.code !== "" ? fields.code.trim() : undefined;
    if (message !== "" || code !== undefined) {
      const suffix = code === undefined ? "" : ` (code ${code})`;
      const text = redactDatabaseUrls(`${message}${suffix}`).trim();
      if (text !== "") parts.push(depth === 0 ? text : `cause: ${text}`);
    }
    current = fields.cause;
  }
  const detail = parts.filter((part) => part !== "").join("; ");
  return detail === "" ? "unknown error" : detail;
}

const entry = process.argv[1];
if (entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)) {
  runMigrations().then(
    () => {
      process.stdout.write("migrations applied\n");
    },
    (error: unknown) => {
      process.stderr.write(`migrate failed: ${formatMigrationError(error)}\n`);
      process.exitCode = 1;
    },
  );
}
