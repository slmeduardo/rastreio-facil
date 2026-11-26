import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Env } from "../config/env.js";

/**
 * Owns the Postgres connection pool. Inject it wherever database access is needed:
 * `database.db` is the Drizzle query builder.
 * The pool connects lazily, so the API boots even if Postgres is still starting.
 */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly client: postgres.Sql;
  readonly db: PostgresJsDatabase;

  constructor(config: ConfigService<Env, true>) {
    this.client = postgres(config.get("DATABASE_URL", { infer: true }), { max: 10 });
    this.db = drizzle(this.client);
  }

  async isHealthy(): Promise<boolean> {
    try {
      await this.client`select 1`;
      return true;
    } catch {
      return false;
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await this.client.end();
  }
}
