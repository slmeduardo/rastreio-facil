import { defineConfig } from "vitest/config";
import { resolveTestDatabaseUrl } from "./src/db/test-database.js";

/** Tests that need a real Postgres: only `pnpm db:up` first (globalSetup recreates rastreio_test). */
export default defineConfig({
  test: {
    include: ["src/**/*.int-spec.ts"],
    globalSetup: ["src/db/test-database.ts"],
    // Set before any test file imports the AppModule (ConfigModule reads process.env on import).
    // Never depends on apps/api/.env, which CI does not have.
    env: { NODE_ENV: "test", DATABASE_URL: resolveTestDatabaseUrl() },
  },
});
