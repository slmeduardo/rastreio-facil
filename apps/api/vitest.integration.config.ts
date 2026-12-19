import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";
import {
  resolveTestDatabaseUrl,
  TEST_CPF_HASH_SECRET,
  TEST_THROTTLE_KEY_SECRET,
} from "./src/db/test-database.js";

/** Tests that need a real Postgres: only `pnpm db:up` first (globalSetup recreates rastreio_test). */
export default defineConfig({
  test: {
    include: ["src/**/*.int-spec.ts"],
    globalSetup: ["src/db/test-database.ts"],
    // One file at a time: they share the database, and every app sweeps it at boot (`PeriodicTask`),
    // taking rows from another file's test (the expiry skips rows locked by another sweeper).
    fileParallelism: false,
    // Set before any test file imports the AppModule (ConfigModule reads process.env on import).
    // Never depends on apps/api/.env, which CI does not have.
    // TRUST_PROXY stays at its default (false).
    env: {
      NODE_ENV: "test",
      DATABASE_URL: resolveTestDatabaseUrl(),
      THROTTLE_KEY_SECRET: TEST_THROTTLE_KEY_SECRET,
      CPF_HASH_SECRET: TEST_CPF_HASH_SECRET,
      // Emails stay in the process (MemoryMailer); APP_URL keeps its default (http://localhost:8081).
      MAIL_TRANSPORT: "memory",
      PIX_PROVIDER: "fake",
      GEOCODER: "fake",
      RECEIPT_STORAGE: "local",
      RECEIPT_STORAGE_DIR: join(tmpdir(), "rastreio-test-receipts"),
      // The default test app runs with CORS on, as the Expo web app of `pnpm web` needs.
      CORS_ORIGINS: "http://localhost:8081",
      // Quoted in the account deletion email (plan 0008); synthetic, like every test value.
      SUPPORT_EMAIL: "suporte@example.com",
      // Support panel allowlist (part 12): loopback and the 2001:db8::/32 range of `uniqueIp`.
      ADMIN_ALLOWED_IPS: "127.0.0.1, ::1, 2001:db8::/32",
    },
  },
});
