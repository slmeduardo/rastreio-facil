import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Env } from "../config/env.js";
import * as schema from "./schema.js";

export type Database = PostgresJsDatabase<typeof schema>;

/** Anything that can run queries: the database or a transaction. */
export type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete" | "execute">;

/**
 * Owns the Postgres connection pool. Inject it wherever database access is needed:
 * `database.db` is the Drizzle query builder.
 * The pool connects lazily, so the API boots even if Postgres is still starting.
 */
@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly client: postgres.Sql;
  readonly db: Database;

  constructor(config: ConfigService<Env, true>) {
    this.client = postgres(config.get("DATABASE_URL", { infer: true }), { max: 10 });
    this.db = drizzle(this.client, { schema, casing: "snake_case" });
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
