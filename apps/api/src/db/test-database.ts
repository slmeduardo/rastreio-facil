import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/**
 * Test-only: never import from production code.
 *
 * `pnpm test:db` runs against a disposable `rastreio_test` database on the local Postgres, never the
 * dev database. `TEST_DATABASE_URL` may only change the port or the credentials, never the server.
 * Limit: a tunnel on localhost could still lead to another server.
 */

const DEFAULT_URL = "postgres://rastreio:rastreio@localhost:5432/rastreio_test";
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const GUARD_MESSAGE =
  "TEST_DATABASE_URL must be postgres://<user>:<password>@<local host>:<port>/rastreio_test";

/**
 * Returns the validated test database URL. Ignores `DATABASE_URL` and `.env` on purpose.
 * The error never carries the URL (it may hold a password), not even as `cause`.
 */
export function resolveTestDatabaseUrl(raw = process.env.TEST_DATABASE_URL ?? DEFAULT_URL): string {
  const url = URL.parse(raw);
  if (
    url === null ||
    url.protocol !== "postgres:" ||
    !LOCAL_HOSTS.has(url.hostname) ||
    url.pathname !== "/rastreio_test" ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new Error(GUARD_MESSAGE);
  }
  // Return what URL parsed, not `raw`: postgres.js parses some inputs differently.
  return url.href;
}

/** Vitest globalSetup: recreates `rastreio_test` and applies every migration from scratch. */
export async function setup(): Promise<void> {
  const url = resolveTestDatabaseUrl();

  const admin = postgres(url, { database: "postgres", max: 1, onnotice: () => {} });
  try {
    await admin`drop database if exists rastreio_test with (force)`;
    await admin`create database rastreio_test`;
  } finally {
    await admin.end();
  }

  const client = postgres(url, { max: 1 });
  try {
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
  } finally {
    await client.end();
  }
}
