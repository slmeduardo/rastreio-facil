import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { sql } from "drizzle-orm";
import { AppModule } from "../app.module.js";
import { APP_OPTIONS, configureApp, createFastifyAdapter, readBootEnv } from "../app-setup.js";
import type { Env } from "../config/env.js";
import { type Database, DatabaseService } from "../db/database.service.js";
import { FakePixProvider } from "../payments/fake-pix-provider.js";
import { PixProvider } from "../payments/pix-provider.js";

/**
 * Test-only: never import from production code.
 * One app per test file: `beforeAll(createTestApp)` and `afterAll(() => app.close())` (closing
 * fires onApplicationShutdown, which ends the pool; otherwise the Vitest worker never exits).
 * Calls go through `app.inject()`, without opening a port.
 */
export interface TestApp {
  app: NestFastifyApplication;
  db: Database;
  /** Every route registered in Fastify, as `"<METHOD> <url>"`. */
  routes: string[];
}

export interface TestAppOptions {
  /**
   * Overrides applied on top of the validated env before the Fastify adapter is created. Only what
   * the adapter and `configureApp` read (`TRUST_PROXY`, `CORS_ORIGINS`) is affected: the
   * ConfigService keeps reading process.env.
   */
  env?: Partial<Env>;
}

export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  // Same path as main.ts: readBootEnv + createFastifyAdapter + APP_OPTIONS + configureApp.
  const env = { ...readBootEnv(process.env), ...options.env };
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(
    createFastifyAdapter(env),
    APP_OPTIONS,
  );
  configureApp(app, env);

  const routes: string[] = [];
  app
    .getHttpAdapter()
    .getInstance()
    .addHook("onRoute", (route) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) routes.push(`${method} ${route.url}`);
    });

  await app.init();
  await app.getHttpAdapter().getInstance().ready();

  // The API itself must be on the disposable database, not only the test's own clients.
  const { db } = app.get(DatabaseService);
  const [row] = await db.execute<{ name: string }>(sql`select current_database() as name`);
  if (row?.name !== "rastreio_test") {
    await app.close();
    throw new Error("The test app is not connected to rastreio_test");
  }
  return { app, db, routes };
}

/** The simulated Pix provider of the app, to inspect charges and force failures. */
export function getFakePixProvider(app: NestFastifyApplication): FakePixProvider {
  const provider = app.get(PixProvider);
  if (!(provider instanceof FakePixProvider)) {
    throw new Error("The test app must use PIX_PROVIDER=fake");
  }
  return provider;
}
