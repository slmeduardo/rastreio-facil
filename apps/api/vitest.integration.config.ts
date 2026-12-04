import { defineConfig } from "vitest/config";

/** Tests that need a real Postgres: only `pnpm db:up` first (globalSetup recreates rastreio_test). */
export default defineConfig({
  test: {
    include: ["src/**/*.int-spec.ts"],
    globalSetup: ["src/db/test-database.ts"],
  },
});
