import * as crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDummyHash, hashPassword, verifyPassword } from "./password.js";

vi.mock("node:crypto", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:crypto")>();
  return { ...original, argon2: vi.fn(original.argon2) };
});

const argon2Spy = vi.mocked(crypto.argon2);

beforeEach(() => {
  argon2Spy.mockClear();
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
  ])("returns false for %s without computing", async (_label, stored) => {
    await expect(verifyPassword("password", stored)).resolves.toBe(false);
    expect(argon2Spy).not.toHaveBeenCalled();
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
