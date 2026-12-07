import { randomInt, randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import {
  type ApiErrorCode,
  apiErrorSchema,
  RESET_PASSWORD_PATH,
  RULES,
  type UserRole,
} from "@rastreio/shared";
import { and, asc, eq, sql } from "drizzle-orm";
import { expect, vi } from "vitest";
import {
  type EmailTokenPurpose,
  THROTTLE_RULES,
  type ThrottleScope,
} from "../auth/auth.constants.js";
import { EmailTokenService } from "../auth/email-token.service.js";
import { hashLimiter, hashPassword } from "../auth/password.js";
import { SessionService } from "../auth/session.service.js";
import { hashSessionToken } from "../auth/session-token.js";
import { type ThrottleSubject, throttleKeyHash } from "../auth/throttle-key.js";
import { DEFAULT_APP_URL } from "../config/env.js";
import { type Database, DatabaseService } from "../db/database.service.js";
import {
  authThrottles,
  emailTokens,
  loads,
  sessions,
  termsAcceptances,
  users,
} from "../db/schema.js";
import { TEST_THROTTLE_KEY_SECRET } from "../db/test-database.js";
import { Mailer, type MailMessage } from "../mail/mailer.js";
import { MemoryMailer } from "../mail/memory.mailer.js";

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

/**
 * An IPv6 documentation address (RFC 3849) in a random /64. The attempt counters are shared by every
 * test file running in parallel, so each test that calls a throttled route uses its own client IP.
 */
export function uniqueIp(): string {
  return `2001:db8:${randomInt(0x10000).toString(16)}:${randomInt(0x10000).toString(16)}::1`;
}

type InjectOptions = Exclude<Parameters<NestFastifyApplication["inject"]>[0], string>;

/**
 * `app.inject` with a unique `remoteAddress` unless the test passes one. Every call to a throttled
 * route goes through here: the default 127.0.0.1 fails the isolation guard (db/test-database.ts).
 */
export function inject(app: NestFastifyApplication, options: InjectOptions) {
  return app.inject({ ...options, remoteAddress: options.remoteAddress ?? uniqueIp() });
}

function keyHashOf(scope: ThrottleScope, subject: Partial<ThrottleSubject>): string {
  return throttleKeyHash(TEST_THROTTLE_KEY_SECRET, scope, { email: "", ip: "", ...subject });
}

/**
 * The counter of one key (never a global count), with the deadlines computed by the database:
 * `expires_at` as text (keeps the microseconds) and the seconds left.
 */
export async function throttleRow(
  db: Database,
  scope: ThrottleScope,
  subject: Partial<ThrottleSubject>,
) {
  const [row] = await db
    .select({
      attempts: authThrottles.attempts,
      expiresAtText: sql<string>`${authThrottles.expiresAt}::text`,
      expiresInSeconds: sql<number>`extract(epoch from ${authThrottles.expiresAt} - now())::int`,
    })
    .from(authThrottles)
    .where(
      and(eq(authThrottles.scope, scope), eq(authThrottles.keyHash, keyHashOf(scope, subject))),
    );
  return row;
}

/**
 * What the throttle stored (attempts and the exact `expires_at`), without the seconds left: comparing
 * two reads of `expiresInSeconds` is flaky because `now()` may cross a second boundary between them.
 */
export async function storedThrottleRow(
  db: Database,
  scope: ThrottleScope,
  subject: Partial<ThrottleSubject>,
) {
  const row = await throttleRow(db, scope, subject);
  return row && { attempts: row.attempts, expiresAtText: row.expiresAtText };
}

/** Moves the end of a window with the database clock (negative = already expired). */
export async function ageThrottle(
  db: Database,
  scope: ThrottleScope,
  subject: Partial<ThrottleSubject>,
  { expiresInMinutes }: { expiresInMinutes: number },
): Promise<void> {
  await db
    .update(authThrottles)
    .set({ expiresAt: sql`now() + make_interval(mins => ${expiresInMinutes})` })
    .where(
      and(eq(authThrottles.scope, scope), eq(authThrottles.keyHash, keyHashOf(scope, subject))),
    );
}

/** Writes a counter with `attempts` and the scope's full window: high limits without many hashes. */
export async function seedThrottle(
  db: Database,
  scope: ThrottleScope,
  subject: Partial<ThrottleSubject>,
  attempts: number,
): Promise<void> {
  const expiresAt = sql`now() + make_interval(mins => ${THROTTLE_RULES[scope].windowMinutes})`;
  await db
    .insert(authThrottles)
    .values({ scope, keyHash: keyHashOf(scope, subject), attempts, expiresAt })
    .onConflictDoUpdate({
      target: [authThrottles.scope, authThrottles.keyHash],
      set: { attempts, expiresAt },
    });
}

/**
 * The email tokens of one user and purpose, oldest first, with the deadlines computed by the
 * database (`expires_at` as text and the seconds left).
 */
export async function emailTokenRows(db: Database, userId: string, purpose: EmailTokenPurpose) {
  return db
    .select({
      tokenHash: emailTokens.tokenHash,
      expiresAtText: sql<string>`${emailTokens.expiresAt}::text`,
      expiresInSeconds: sql<number>`extract(epoch from ${emailTokens.expiresAt} - now())::int`,
    })
    .from(emailTokens)
    .where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose)))
    .orderBy(asc(emailTokens.createdAt), asc(emailTokens.id));
}

/**
 * Moves the deadline of one email token with the database clock (negative = already expired). The
 * creation goes back too when needed, so the `expires_at > created_at` check always holds.
 */
export async function ageEmailToken(
  db: Database,
  tokenHash: string,
  { expiresInMinutes }: { expiresInMinutes: number },
): Promise<void> {
  const expiresAt = sql`now() + make_interval(mins => ${expiresInMinutes})`;
  await db
    .update(emailTokens)
    .set({
      expiresAt,
      createdAt: sql`least(${emailTokens.createdAt}, ${expiresAt} - interval '1 minute')`,
    })
    .where(eq(emailTokens.tokenHash, tokenHash));
}

/** `EmailTokenService.issue` for an account that must be active: a `null` fails the test. */
export async function issueEmailToken(
  app: NestFastifyApplication,
  userId: string,
  purpose: EmailTokenPurpose,
): Promise<string> {
  const token = await app.get(EmailTokenService).issue(userId, purpose);
  if (token === null) throw new Error("issue returned null for an active account");
  return token;
}

/** The values `users_deleted_anonymized` requires (decision 2 of plan 0008), plus `deleted_at`. */
export const ANONYMIZED_USER = {
  email: sql`'deleted-' || ${users.id}::text || '@invalid'`,
  passwordHash: "!",
  emailVerifiedAt: null,
  passwordChangedAt: null,
  deletedAt: sql`now()`,
};

/**
 * Leaves an account as the deletion of plan 0008 does (tokens, then sessions, then the anonymized
 * row), straight in the database: tests of the other flows use it to meet a deleted account.
 */
export async function markAccountDeleted(db: Database, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(emailTokens).where(eq(emailTokens.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.update(users).set(ANONYMIZED_USER).where(eq(users.id, userId));
  });
}

/** The whole `users` row of one id (undefined when there is none). */
export async function userRow(db: Database, id: string) {
  const [row] = await db.select().from(users).where(eq(users.id, id));
  return row;
}

type LoadStatus = typeof loads.$inferSelect.status;

export interface LoadFixture {
  shipperId: string;
  /** Required by `linked` and `tracking`; optional for `closed` (completed with it, cancelled without). */
  driverId?: string;
  status: LoadStatus;
}

/**
 * A load in `status` with the smallest set of columns its checks accept (no route writes loads yet,
 * plans 0016 and 0017). Returns its id.
 */
export async function insertLoad(
  db: Database,
  { shipperId, driverId, status }: LoadFixture,
): Promise<string> {
  const paid = status !== "awaiting_payment" && status !== "payment_expired";
  const withDriver =
    status === "linked" || status === "tracking" || (status === "closed" && !!driverId);
  if (withDriver && driverId === undefined) throw new Error(`a ${status} load needs a driver`);
  const tracked = status === "tracking" || (status === "closed" && withDriver);
  const closed = status === "closed";
  const [row] = await db
    .insert(loads)
    .values({
      shipperId,
      driverId: withDriver ? driverId : null,
      status,
      outcome: closed ? (tracked ? "completed" : "cancelled") : null,
      priceCents: RULES.LOAD_PRICE_CENTS,
      driverRewardCents: RULES.DRIVER_REWARD_CENTS,
      platformShareCents: RULES.PLATFORM_SHARE_CENTS,
      pickupAddress: "Rua A, 1",
      pickupLat: -23.55,
      pickupLng: -46.63,
      dropoffAddress: "Rua B, 2",
      dropoffLat: -22.9,
      dropoffLng: -43.2,
      paidAt: paid ? sql`now() - interval '2 hours'` : null,
      trackingStartedAt: tracked ? sql`now() - interval '1 hour'` : null,
      closedAt: closed ? sql`now()` : null,
    })
    .returning({ id: loads.id });
  if (!row) throw new Error("insert returned no row");
  return row.id;
}

/** The emails the app sent to one address (`MAIL_TRANSPORT=memory` in pnpm test:db). */
export function mailsTo(app: NestFastifyApplication, email: string): MailMessage[] {
  const mailer = app.get(Mailer);
  if (!(mailer instanceof MemoryMailer)) {
    throw new Error("The test app must use MAIL_TRANSPORT=memory");
  }
  return mailer.sentTo(email);
}

/** The raw token of an email with a link; the link must point to `<APP_URL><path>`. */
export function tokenFromMail(message: MailMessage, path = RESET_PASSWORD_PATH): string {
  const match = /(\S+)#token=([A-Za-z0-9_-]+)/.exec(message.text);
  expect(match?.[1]).toBe(`${DEFAULT_APP_URL}${path}`);
  const token = match?.[2];
  if (token === undefined) throw new Error("no token in the email");
  return token;
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

/** A promise with its `resolve` exposed. */
export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * Holds the **next** password hash (`hashLimiter.run`) until `release()`: `entered` settles when that
 * hash starts. Later hashes use the original. Files that use it call `vi.restoreAllMocks()` in
 * `afterEach`.
 */
export function gateNextHash(): { entered: Promise<void>; release: () => void } {
  const entered = deferred<void>();
  const gate = deferred<void>();
  const original = hashLimiter.run.bind(hashLimiter);
  vi.spyOn(hashLimiter, "run").mockImplementationOnce(async (task) => {
    entered.resolve();
    await gate.promise;
    return original(task);
  });
  return { entered: entered.promise, release: () => gate.resolve() };
}

/** Every error response must be a valid ApiError from @rastreio/shared. */
export function expectApiError(res: InjectResponse, status: number, code: ApiErrorCode) {
  expect(res.statusCode).toBe(status);
  const parsed = apiErrorSchema.safeParse(JSON.parse(res.body));
  expect(parsed.success).toBe(true);
  expect(parsed.data?.code).toBe(code);
  return parsed.data;
}
