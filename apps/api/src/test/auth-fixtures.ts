import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { type ApiErrorCode, apiErrorSchema, type UserRole } from "@rastreio/shared";
import { eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import { hashPassword } from "../auth/password.js";
import { SessionService } from "../auth/session.service.js";
import { hashSessionToken } from "../auth/session-token.js";
import { type Database, DatabaseService } from "../db/database.service.js";
import { sessions, termsAcceptances, users } from "../db/schema.js";

/**
 * Test-only: never import from production code.
 * Integration files run in parallel and write for real (no rollback), so every check filters by
 * the test's own email or user id: never a global `count(*)`. Synthetic data only (CI logs are
 * public).
 */

export function uniqueEmail(): string {
  return `test-${randomUUID()}@example.com`;
}

/** The user, acceptances and sessions of one email, one query per table. */
export async function rowsFor(db: Database, email: string) {
  const userRows = await db.select().from(users).where(eq(users.email, email));
  const user = userRows[0];
  if (!user) return { users: userRows, acceptances: [], sessions: [] };
  const acceptances = await db
    .select()
    .from(termsAcceptances)
    .where(eq(termsAcceptances.userId, user.id));
  const sessionRows = await db.select().from(sessions).where(eq(sessions.userId, user.id));
  return { users: userRows, acceptances, sessions: sessionRows };
}

/**
 * Moves a session in time with the database clock, in a single UPDATE (so the
 * `expires_at > created_at` check always holds). Fractions of a day are allowed.
 * Time in these tests is controlled only by the database: `vi.useFakeTimers` cannot move `now()`.
 */
export async function ageSession(
  db: Database,
  tokenHash: string,
  { createdDaysAgo, expiresInDays }: { createdDaysAgo: number; expiresInDays: number },
): Promise<void> {
  await db
    .update(sessions)
    .set({
      createdAt: sql`now() - ${createdDaysAgo} * interval '1 day'`,
      expiresAt: sql`now() + ${expiresInDays} * interval '1 day'`,
    })
    .where(eq(sessions.tokenHash, tokenHash));
}

export const FIXTURE_PASSWORD = "fixture password";
let fixtureHash: Promise<string> | undefined;

/**
 * A logged-in user without going through /auth/signup: the password hash is computed once per
 * file, and the session comes from the real SessionService.
 */
export async function createUserWithSession(
  app: NestFastifyApplication,
  { role }: { role: UserRole },
) {
  fixtureHash ??= hashPassword(FIXTURE_PASSWORD);
  const { db } = app.get(DatabaseService);
  const email = uniqueEmail();
  const [user] = await db
    .insert(users)
    .values({ email, passwordHash: await fixtureHash, role })
    .returning();
  if (!user) throw new Error("insert returned no row");
  const token = await app.get(SessionService).create(db, user.id);
  return { user, email, token, tokenHash: hashSessionToken(token) };
}

interface InjectResponse {
  statusCode: number;
  body: string;
}

/** Every error response must be a valid ApiError from @rastreio/shared. */
export function expectApiError(res: InjectResponse, status: number, code: ApiErrorCode) {
  expect(res.statusCode).toBe(status);
  const parsed = apiErrorSchema.safeParse(JSON.parse(res.body));
  expect(parsed.success).toBe(true);
  expect(parsed.data?.code).toBe(code);
  return parsed.data;
}
