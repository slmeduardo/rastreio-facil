import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { throttleKeyHash } from "../auth/throttle-key.js";
import { LOCAL_HOSTS } from "../config/local-hosts.js";
import type { Database } from "./database.service.js";
import { authThrottles } from "./schema.js";

/**
 * Test-only: never import from production code.
 *
 * `pnpm test:db` runs against a disposable `rastreio_test` database on the local Postgres, never the
 * dev database. `TEST_DATABASE_URL` may only change the port or the credentials, never the server.
 * Limit: a tunnel on localhost could still lead to another server.
 */

/** `THROTTLE_KEY_SECRET` of `pnpm test:db` (vitest.integration.config.ts): fixed, test-only. */
export const TEST_THROTTLE_KEY_SECRET = "test-only-throttle-key-secret-not-for-real-use";

/** `CPF_HASH_SECRET` of `pnpm test:db` (vitest.integration.config.ts): fixed, test-only. */
export const TEST_CPF_HASH_SECRET = "test-only-cpf-hash-secret-not-for-real-use";

const DEFAULT_URL = "postgres://rastreio:rastreio@localhost:5432/rastreio_test";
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

/** The default `remoteAddress` of `app.inject` (light-my-request). */
const DEFAULT_INJECT_IP = "127.0.0.1";

/**
 * Isolation guard, called in the `afterAll` of the files that call throttled routes (an error thrown
 * by a globalSetup teardown does not fail `pnpm test:db`). Test files run in parallel and share the
 * attempt counters, so every request to a throttled route must use a unique IP (`inject` from
 * test/auth-fixtures.ts). A `login_ip`, `signup_ip`, `reset_request_ip`, `reset_confirm_ip` or
 * `verify_confirm_ip` row for the default inject IP means a test did not (every `login_email_ip` hit
 * goes through `login_ip` first, and every `reset_request_email` hit through `reset_request_ip`, so
 * the IP scopes are enough; `verify_request_email` is keyed by the email only).
 */
export async function assertDefaultInjectIpUnused(db: Database): Promise<void> {
  const scopes = [
    "login_ip",
    "signup_ip",
    "reset_request_ip",
    "reset_confirm_ip",
    "verify_confirm_ip",
    "admin_login_ip",
    "admin_verify_ip",
  ] as const;
  const keyHashes = scopes.map((scope) =>
    throttleKeyHash(TEST_THROTTLE_KEY_SECRET, scope, { email: "", ip: DEFAULT_INJECT_IP }),
  );
  const rows = await db
    .select({ scope: authThrottles.scope })
    .from(authThrottles)
    .where(inArray(authThrottles.keyHash, keyHashes));
  if (rows.length > 0) {
    throw new Error(
      `A test hit a throttled route with the default inject IP ${DEFAULT_INJECT_IP}; use \`inject\` from test/auth-fixtures.ts`,
    );
  }
}
