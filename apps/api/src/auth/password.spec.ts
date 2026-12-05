import * as crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapacityExceededError } from "../common/http-errors.js";
import { HASH_MAX_CONCURRENCY, HASH_MAX_QUEUE } from "./auth.constants.js";
import { getDummyHash, hashLimiter, hashPassword, verifyPassword } from "./password.js";

vi.mock("node:crypto", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:crypto")>();
  return { ...original, argon2: vi.fn(original.argon2) };
});

const argon2Spy = vi.mocked(crypto.argon2);

beforeEach(() => {
  argon2Spy.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const PHC = /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;

describe("hashPassword / verifyPassword", () => {
  it("produces a PHC Argon2id hash with the OWASP parameters and a fresh salt", async () => {
    const first = await hashPassword("correct horse");
    const second = await hashPassword("correct horse");

    expect(first).toMatch(PHC);
    expect(second).toMatch(PHC);
    expect(first.split("$")[4]).not.toBe(second.split("$")[4]);
    expect(first).not.toContain("correct horse");
  });

  it("accepts the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("correct horse");

    await expect(verifyPassword("correct horse", hash)).resolves.toBe(true);
    await expect(verifyPassword("correct horse ", hash)).resolves.toBe(false);
    await expect(verifyPassword("wrong", hash)).resolves.toBe(false);
  });

  it("reads the parameters from the hash itself", async () => {
    const salt = crypto.randomBytes(16);
    const key = crypto.argon2Sync("argon2id", {
      message: "older cost",
      nonce: salt,
      memory: 12288,
      passes: 3,
      parallelism: 1,
      tagLength: 32,
    });
    const b64 = (buffer: Buffer) => buffer.toString("base64").replace(/=+$/, "");
    const hash = `$argon2id$v=19$m=12288,t=3,p=1$${b64(salt)}$${b64(key)}`;

    await expect(verifyPassword("older cost", hash)).resolves.toBe(true);
    await expect(verifyPassword("other", hash)).resolves.toBe(false);
  });

  it("treats the composed and decomposed forms of ç as the same password (NFKC)", async () => {
    const composed = "ação-segura";
    const decomposed = "ação-segura";
    expect(composed).not.toBe(decomposed);

    const hash = await hashPassword(composed);

    await expect(verifyPassword(decomposed, hash)).resolves.toBe(true);
  });

  const salt = "c2FsdHNhbHRzYWx0c2FsdA";
  const tag = "aGFzaGhhc2hoYXNoaGFzaGhhc2hoYXNoaGFzaGhhc2g";
  it.each([
    ["a plain string", "hash"],
    ["an empty string", ""],
    ["a missing hash", `$argon2id$v=19$m=19456,t=2,p=1$${salt}`],
    ["missing parameters", `$argon2id$v=19$m=19456,t=2$${salt}$${tag}`],
    ["argon2i", `$argon2i$v=19$m=19456,t=2,p=1$${salt}$${tag}`],
    ["version 16", `$argon2id$v=16$m=19456,t=2,p=1$${salt}$${tag}`],
    ["scrypt", `scrypt$16384$8$1$${salt}$${tag}`],
    ["4 GiB of memory", `$argon2id$v=19$m=4194304,t=2,p=1$${salt}$${tag}`],
    ["too many passes", `$argon2id$v=19$m=19456,t=11,p=1$${salt}$${tag}`],
    ["too much parallelism", `$argon2id$v=19$m=19456,t=2,p=5$${salt}$${tag}`],
  ])("returns false for %s without computing or taking a hash slot", async (_label, stored) => {
    const runSpy = vi.spyOn(hashLimiter, "run");

    await expect(verifyPassword("password", stored)).resolves.toBe(false);
    expect(argon2Spy).not.toHaveBeenCalled();
    expect(runSpy).not.toHaveBeenCalled();
  });
});

describe("getDummyHash", () => {
  it("uses the current parameters and is memoized", async () => {
    const first = await getDummyHash();
    const second = await getDummyHash();

    expect(first).toMatch(PHC);
    expect(second).toBe(first);
  });
});

describe("hashLimiter", () => {
  it("runs 2 hashes, queues 16 and refuses the 19th with CapacityExceededError", async () => {
    expect([HASH_MAX_CONCURRENCY, HASH_MAX_QUEUE]).toEqual([2, 16]);
    const releases: Array<() => void> = [];
    const started: number[] = [];
    const tasks = Array.from({ length: 18 }, (_, index) =>
      hashLimiter.run(
        () =>
          new Promise<number>((resolve) => {
            started.push(index);
            releases.push(() => resolve(index));
          }),
      ),
    );

    await expect(hashLimiter.run(async () => "never")).rejects.toBeInstanceOf(
      CapacityExceededError,
    );
    expect(started).toEqual([0, 1]);

    // Drain: each release hands the slot to the next task in the queue.
    for (let done = 0; done < 18; done += 1) {
      await vi.waitFor(() => expect(releases.length).toBeGreaterThan(done));
      releases[done]?.();
    }
    await expect(Promise.all(tasks)).resolves.toEqual(Array.from({ length: 18 }, (_, i) => i));
  });
});
