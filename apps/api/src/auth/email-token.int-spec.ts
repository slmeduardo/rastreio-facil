import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ageEmailToken, createUserWithSession, emailTokenRows } from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";
import { EMAIL_TOKEN_TTL_MINUTES } from "./auth.constants.js";
import { EmailTokenService } from "./email-token.service.js";
import { hashSessionToken } from "./session-token.js";

/**
 * EmailTokenService against the real table. Every check filters by the test's own user: other files
 * write to the same table in parallel.
 */

let testApp: TestApp;
let tokens: EmailTokenService;

beforeAll(async () => {
  testApp = await createTestApp();
  tokens = testApp.app.get(EmailTokenService);
});

afterAll(async () => {
  await testApp.app.close();
});

async function newUserId(): Promise<string> {
  const { user } = await createUserWithSession(testApp.app, { role: "driver" });
  return user.id;
}

/** `issue` `times` times in sequence, oldest first. */
async function issueTimes(userId: string, times: number): Promise<string[]> {
  const issued: string[] = [];
  for (let i = 0; i < times; i += 1) {
    issued.push(await tokens.issue(userId, "password_reset"));
  }
  return issued;
}

function consume(userId: string, token: string, purpose = "password_reset" as const) {
  return testApp.db.transaction((tx) => tokens.consume(tx, { userId, token, purpose }));
}

describe("issue", () => {
  it("stores only sha256(token), with the deadline from the database clock", async () => {
    const userId = await newUserId();

    const token = await tokens.issue(userId, "password_reset");

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const rows = await emailTokenRows(testApp.db, userId, "password_reset");
    expect(rows.map((row) => row.tokenHash)).toEqual([hashSessionToken(token)]);
    const ttlSeconds = EMAIL_TOKEN_TTL_MINUTES.password_reset * 60;
    expect(rows[0]?.expiresInSeconds).toBeGreaterThanOrEqual(ttlSeconds - 5);
    expect(rows[0]?.expiresInSeconds).toBeLessThanOrEqual(ttlSeconds);

    const raw = await testApp.db.execute<Record<string, unknown>>(
      sql`select * from email_tokens where user_id = ${userId}`,
    );
    expect(JSON.stringify(raw)).not.toContain(token);
  });

  it("keeps at most 3 valid tokens: a 4th drops the oldest", async () => {
    const userId = await newUserId();

    const [first = "", ...newest] = await issueTimes(userId, 4);

    expect(await emailTokenRows(testApp.db, userId, "password_reset")).toHaveLength(3);
    expect(await tokens.findValid(first, "password_reset")).toBeNull();
    for (const token of newest) {
      expect(await tokens.findValid(token, "password_reset")).toBe(userId);
    }
  });

  it("keeps at most 3 valid tokens under concurrent issues", async () => {
    const userId = await newUserId();

    await Promise.all(Array.from({ length: 6 }, () => tokens.issue(userId, "password_reset")));

    expect(await emailTokenRows(testApp.db, userId, "password_reset")).toHaveLength(3);
  });

  it("deletes the user's expired token at the next issue", async () => {
    const userId = await newUserId();
    const [expired = "", valid = ""] = await issueTimes(userId, 2);
    await ageEmailToken(testApp.db, hashSessionToken(expired), { expiresInMinutes: -1 });

    const fresh = await tokens.issue(userId, "password_reset");

    const rows = await emailTokenRows(testApp.db, userId, "password_reset");
    expect(rows.map((row) => row.tokenHash)).toEqual([
      hashSessionToken(valid),
      hashSessionToken(fresh),
    ]);
  });

  it("throws for an unknown user and issues nothing", async () => {
    const unknown = "00000000-0000-4000-8000-0000000000ff";

    await expect(tokens.issue(unknown, "password_reset")).rejects.toThrow("user not found");
    expect(await emailTokenRows(testApp.db, unknown, "password_reset")).toEqual([]);
  });
});

describe("deadline", () => {
  it("an expired token is neither found nor consumed", async () => {
    const userId = await newUserId();
    const token = await tokens.issue(userId, "password_reset");
    await ageEmailToken(testApp.db, hashSessionToken(token), { expiresInMinutes: -1 });

    expect(await tokens.findValid(token, "password_reset")).toBeNull();
    expect(await consume(userId, token)).toBe(false);
  });
});

describe("purpose", () => {
  it("keeps the purposes apart", async () => {
    const userId = await newUserId();
    const reset = await tokens.issue(userId, "password_reset");
    const verification = await tokens.issue(userId, "email_verification");

    expect(await tokens.findValid(reset, "email_verification")).toBeNull();
    expect(
      await testApp.db.transaction((tx) =>
        tokens.consume(tx, { userId, token: reset, purpose: "email_verification" }),
      ),
    ).toBe(false);

    expect(await consume(userId, reset)).toBe(true);
    expect(await tokens.findValid(verification, "email_verification")).toBe(userId);
  });
});

describe("single use", () => {
  it("consuming one of 3 valid tokens deletes all of them", async () => {
    const userId = await newUserId();
    const [, second = ""] = await issueTimes(userId, 3);

    expect(await consume(userId, second)).toBe(true);

    expect(await emailTokenRows(testApp.db, userId, "password_reset")).toEqual([]);
    expect(await consume(userId, second)).toBe(false);
  });

  it("lets exactly one of two simultaneous uses of the same token through", async () => {
    const userId = await newUserId();
    const token = await tokens.issue(userId, "password_reset");

    const results = await Promise.all([consume(userId, token), consume(userId, token)]);

    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("refuses the user id of another account and deletes nothing", async () => {
    const userId = await newUserId();
    const otherId = await newUserId();
    const token = await tokens.issue(userId, "password_reset");
    const otherToken = await tokens.issue(otherId, "password_reset");

    expect(await consume(otherId, token)).toBe(false);

    expect(await tokens.findValid(token, "password_reset")).toBe(userId);
    expect(await tokens.findValid(otherToken, "password_reset")).toBe(otherId);
  });

  it("refuses a malformed token without querying", async () => {
    const userId = await newUserId();

    expect(await tokens.findValid("not a token", "password_reset")).toBeNull();
    expect(await consume(userId, "not a token")).toBe(false);
  });
});

describe("purgeExpired", () => {
  it("deletes expired tokens and keeps the valid ones", async () => {
    const userId = await newUserId();
    const [expired = "", valid = ""] = await issueTimes(userId, 2);
    await ageEmailToken(testApp.db, hashSessionToken(expired), { expiresInMinutes: -1 });

    await tokens.purgeExpired();

    // A boot purge of another file may have removed the expired row first: the outcome is the same.
    const rows = await emailTokenRows(testApp.db, userId, "password_reset");
    expect(rows.map((row) => row.tokenHash)).toEqual([hashSessionToken(valid)]);
  });
});
