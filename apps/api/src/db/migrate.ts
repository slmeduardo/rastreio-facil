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

const entry = process.argv[1];
if (entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)) {
  runMigrations().then(
    () => {
      process.stdout.write("migrations applied\n");
    },
    (error: unknown) => {
      const message = error instanceof Error ? error.message : "unknown error";
      process.stderr.write(`migrate failed: ${message}\n`);
      process.exitCode = 1;
    },
  );
}
