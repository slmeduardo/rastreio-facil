import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TooManyAttemptsException } from "../common/http-errors.js";
import { authThrottles } from "../db/schema.js";
import { TEST_THROTTLE_KEY_SECRET } from "../db/test-database.js";
import {
  ageThrottle,
  seedThrottle,
  throttleRow,
  uniqueEmail,
  uniqueIp,
} from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { THROTTLE_RULES, type ThrottleScope } from "./auth.constants.js";
import { ThrottleService } from "./throttle.service.js";
import { type ThrottleSubject, throttleKeyHash } from "./throttle-key.js";

/**
 * ThrottleService against the real table. Every check filters by the key of the test's own subject
 * (unique email and IP): other files write to the same table in parallel.
 */

let testApp: TestApp;
let throttle: ThrottleService;

beforeAll(async () => {
  testApp = await createTestApp();
  throttle = testApp.app.get(ThrottleService);
});

afterAll(async () => {
  await testApp.app.close();
});

function newSubject(): ThrottleSubject {
  return { email: uniqueEmail(), ip: uniqueIp() };
}

/** Hits `times` times in sequence; every hit must pass. */
async function hitTimes(scope: ThrottleScope, subject: ThrottleSubject, times: number) {
  for (let i = 0; i < times; i += 1) {
    await throttle.hit(scope, subject);
  }
}

async function rejectedHit(scope: ThrottleScope, subject: ThrottleSubject) {
  const error: unknown = await throttle.hit(scope, subject).then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(TooManyAttemptsException);
  return error as TooManyAttemptsException;
}

const SCOPE = "login_email_ip";
const { limit: LIMIT, windowMinutes: WINDOW } = THROTTLE_RULES[SCOPE];

describe("hit", () => {
  it("passes up to the limit, refuses the next with Retry-After and caps the counter", async () => {
    const subject = newSubject();

    await hitTimes(SCOPE, subject, LIMIT);
    const error = await rejectedHit(SCOPE, subject);

    expect(error.getStatus()).toBe(429);
    expect(error.retryAfterSeconds).toBeGreaterThanOrEqual(WINDOW * 60 - 5);
    expect(error.retryAfterSeconds).toBeLessThanOrEqual(WINDOW * 60);
    for (let i = 0; i < 5; i += 1) await rejectedHit(SCOPE, subject);
    expect((await throttleRow(testApp.db, SCOPE, subject))?.attempts).toBe(LIMIT + 1);

    await throttle.clear(SCOPE, subject);
    await hitTimes(SCOPE, subject, LIMIT);
    await rejectedHit(SCOPE, subject);
  });

  it("lets exactly the limit through among simultaneous hits on a new key", async () => {
    const subject = newSubject();

    const results = await Promise.allSettled(
      Array.from({ length: LIMIT + 2 }, () => throttle.hit(SCOPE, subject)),
    );

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(LIMIT);
    const rejected = results.filter((r) => r.status === "rejected");
    expect(rejected).toHaveLength(2);
    for (const r of rejected) expect(r.reason).toBeInstanceOf(TooManyAttemptsException);
  });

  it("opens a new window when the old one is over", async () => {
    const subject = newSubject();
    await hitTimes(SCOPE, subject, LIMIT);
    await ageThrottle(testApp.db, SCOPE, subject, { expiresInMinutes: -1 });

    await throttle.hit(SCOPE, subject);

    const row = await throttleRow(testApp.db, SCOPE, subject);
    expect(row?.attempts).toBe(1);
    expect(row?.expiresInSeconds).toBeGreaterThanOrEqual(WINDOW * 60 - 5);
    expect(row?.expiresInSeconds).toBeLessThanOrEqual(WINDOW * 60);
  });

  it("does not extend the window with a blocked attempt", async () => {
    const subject = newSubject();
    await hitTimes(SCOPE, subject, LIMIT);
    const before = (await throttleRow(testApp.db, SCOPE, subject))?.expiresAtText;

    await rejectedHit(SCOPE, subject);

    expect(before).toBeDefined();
    expect((await throttleRow(testApp.db, SCOPE, subject))?.expiresAtText).toBe(before);
  });
});

describe("hitAll", () => {
  const SCOPES = ["login_ip", "login_email_ip", "login_email"] as const;

  it("takes one attempt in every scope when none is blocked", async () => {
    const subject = newSubject();

    await throttle.hitAll(SCOPES, subject);

    for (const scope of SCOPES) {
      expect((await throttleRow(testApp.db, scope, subject))?.attempts, scope).toBe(1);
    }
  });

  it("stops at a blocked scope, gives the earlier ones back and leaves the later ones alone", async () => {
    const subject = newSubject();
    await seedThrottle(testApp.db, "login_ip", subject, 2);
    await seedThrottle(testApp.db, "login_email_ip", subject, THROTTLE_RULES.login_email_ip.limit);

    const error: unknown = await throttle.hitAll(SCOPES, subject).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(TooManyAttemptsException);
    expect((await throttleRow(testApp.db, "login_ip", subject))?.attempts).toBe(2);
    expect(await throttleRow(testApp.db, "login_email", subject)).toBeUndefined();
  });
});

describe("refund", () => {
  it("takes one attempt back", async () => {
    const subject = newSubject();
    await hitTimes(SCOPE, subject, 3);

    await throttle.refund(SCOPE, subject);

    expect((await throttleRow(testApp.db, SCOPE, subject))?.attempts).toBe(2);
  });

  it("deletes the row of a single attempt", async () => {
    const subject = newSubject();
    await throttle.hit(SCOPE, subject);

    await throttle.refund(SCOPE, subject);

    expect(await throttleRow(testApp.db, SCOPE, subject)).toBeUndefined();
  });

  it("does nothing for a key without a row", async () => {
    const subject = newSubject();

    await throttle.refund(SCOPE, subject);

    expect(await throttleRow(testApp.db, SCOPE, subject)).toBeUndefined();
  });

  it("leaves an expired row alone", async () => {
    const subject = newSubject();
    const keyHash = throttleKeyHash(TEST_THROTTLE_KEY_SECRET, SCOPE, subject);
    const thisRow = and(eq(authThrottles.scope, SCOPE), eq(authThrottles.keyHash, keyHash));
    await seedThrottle(testApp.db, SCOPE, subject, 3);
    await testApp.db
      .update(authThrottles)
      .set({ expiresAt: sql`now() + interval '1 second'` })
      .where(thisRow);

    await testApp.db.transaction(async (tx) => {
      // The lock keeps a purge from another file (at its app boot) away from the row; the refund
      // does not wait for it, because an expired row does not match its WHERE.
      await tx.select().from(authThrottles).where(thisRow).for("update");
      await tx.execute(sql`select pg_sleep(1.1)`);
      // clock_timestamp(): inside this transaction, now() is still the time before the sleep.
      const [expired] = await tx
        .select({ value: sql<boolean>`${authThrottles.expiresAt} < clock_timestamp()` })
        .from(authThrottles)
        .where(thisRow);
      expect(expired?.value).toBe(true);
      const before = await throttleRow(tx, SCOPE, subject);
      expect(before?.attempts).toBe(3);

      await throttle.refund(SCOPE, subject);

      expect(await throttleRow(tx, SCOPE, subject)).toEqual(before);
    });
  });
});

describe("clear", () => {
  it("deletes only the row of that key in that scope", async () => {
    const subject = newSubject();
    await throttle.hit("login_email", subject);
    await throttle.hit("login_email_ip", subject);
    const other = newSubject();
    await throttle.hit("login_email", other);

    await throttle.clear("login_email", subject);

    expect(await throttleRow(testApp.db, "login_email", subject)).toBeUndefined();
    expect((await throttleRow(testApp.db, "login_email_ip", subject))?.attempts).toBe(1);
    expect((await throttleRow(testApp.db, "login_email", other))?.attempts).toBe(1);
  });
});

describe("purgeExpired", () => {
  it("deletes the expired row and keeps the current one", async () => {
    const expired = newSubject();
    const current = newSubject();
    await throttle.hit(SCOPE, expired);
    await throttle.hit(SCOPE, current);
    await ageThrottle(testApp.db, SCOPE, expired, { expiresInMinutes: -1 });

    await throttle.purgeExpired();

    expect(await throttleRow(testApp.db, SCOPE, expired)).toBeUndefined();
    expect((await throttleRow(testApp.db, SCOPE, current))?.attempts).toBe(1);
  });
});

describe("no email or IP in the table (2.6)", () => {
  const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

  it.each(Object.keys(THROTTLE_RULES) as ThrottleScope[])(
    "stores only the HMAC key for %s",
    async (scope) => {
      const subject = { email: uniqueEmail(), ip: "203.0.113.77" };
      const keyHash = throttleKeyHash(TEST_THROTTLE_KEY_SECRET, scope, subject);
      await throttle.hit(scope, subject);

      const rows = await testApp.db.execute<Record<string, unknown>>(
        sql`select * from auth_throttles where scope = ${scope} and key_hash = ${keyHash}`,
      );
      expect(rows).toHaveLength(1);
      const text = JSON.stringify(rows[0]);
      expect(text).not.toContain(subject.email);
      expect(text).not.toContain(subject.ip);
      expect(text).not.toContain(sha256(subject.email));
      expect(text).not.toContain(sha256(subject.ip));
      await throttle.clear(scope, subject);
    },
  );
});
