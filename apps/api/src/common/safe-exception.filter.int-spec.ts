import { randomUUID } from "node:crypto";
import { type ArgumentsHost, Logger } from "@nestjs/common";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Database } from "../db/database.service.js";
import * as schema from "../db/schema.js";
import { resolveTestDatabaseUrl } from "../db/test-database.js";
import { SafeExceptionFilter } from "./safe-exception.filter.js";

/**
 * Proves the log allowlist against a real driver error, not a hand-made one: if the shape of
 * DrizzleQueryError or PostgresError changes, this test notices.
 */

const client = postgres(resolveTestDatabaseUrl(), { max: 1, onnotice: () => {} });
const db: Database = drizzle(client, { schema, casing: "snake_case" });

afterAll(() => client.end());
afterEach(() => {
  vi.restoreAllMocks();
});

describe("SafeExceptionFilter with a real Postgres error", () => {
  it("logs neither the email, the detail nor the SQL of a unique violation", async () => {
    const email = `test-${randomUUID()}@example.com`;
    const user = { email, passwordHash: "hash", role: "driver" } as const;
    await db.insert(schema.users).values(user);

    const error: unknown = await db
      .insert(schema.users)
      .values(user)
      .then(
        () => null,
        (caught: unknown) => caught,
      );
    expect(error).not.toBeNull();

    const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    const sent: { status?: number; body?: unknown } = {};
    const reply = {
      status(code: number) {
        sent.status = code;
        return reply;
      },
      send(payload: unknown) {
        sent.body = payload;
        return reply;
      },
    };
    const host = {
      switchToHttp: () => ({ getResponse: () => reply }),
    } as unknown as ArgumentsHost;

    new SafeExceptionFilter().catch(error, host);

    expect(sent).toEqual({ status: 500, body: { code: "internal_error" } });
    const logged = errorSpy.mock.calls.flat().map(String).join("\n");
    const response = JSON.stringify(sent.body);
    for (const text of [logged, response]) {
      expect(text).not.toContain(email);
      expect(text).not.toContain("Key (email)");
      expect(text).not.toMatch(/insert into/i);
    }
    expect(logged).toContain("code=23505");
    expect(logged).toContain("constraint_name=users_email_unique");
  });
});
