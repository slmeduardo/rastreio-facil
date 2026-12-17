import { existsSync } from "node:fs";

/**
 * Side-effect module, imported by main.ts right after reflect-metadata and before the AppModule:
 * loads apps/api/.env into process.env without overriding variables already set. The env is then
 * validated once, from the raw values, by `readBootEnv` (app-setup.ts) and by the ConfigModule
 * (`ignoreEnvFile: true`). Tests never import this file: vitest.integration.config.ts sets the env.
 */
if (existsSync(".env")) {
  process.loadEnvFile(".env");
}
