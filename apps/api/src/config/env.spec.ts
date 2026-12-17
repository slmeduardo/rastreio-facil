import { CURRENT_TERMS_VERSION } from "@rastreio/shared";
import { describe, expect, it } from "vitest";
import { readBootEnv } from "../app-setup.js";
import { assertDeployable, type Env, validateEnv } from "./env.js";

const DATABASE_URL = "postgres://localhost:5432/rastreio";
const SECRET_32 = "s".repeat(32);

function env(nodeEnv: Env["NODE_ENV"]): Env {
  return { NODE_ENV: nodeEnv, PORT: 3000, DATABASE_URL, TRUST_PROXY: false };
}

/** The error message of `validateEnv`, or undefined when the env is valid. */
function errorOf(raw: Record<string, string | undefined>): string | undefined {
  try {
    validateEnv({ DATABASE_URL, ...raw });
    return undefined;
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("assertDeployable", () => {
  it("refuses production with the draft terms", () => {
    expect(() => assertDeployable(env("production"), "draft")).toThrow(
      'terms version "draft" cannot run in production',
    );
  });

  it.each(["development", "test"] as const)("accepts %s with the draft terms", (nodeEnv) => {
    expect(() => assertDeployable(env(nodeEnv), "draft")).not.toThrow();
  });

  it("accepts production with a published version", () => {
    expect(() => assertDeployable(env("production"), "2027-01-01")).not.toThrow();
  });
});

describe("TRUST_PROXY", () => {
  it.each<[string, string | undefined, false | string[]]>([
    ["absent", undefined, false],
    ["false", "false", false],
    ["one IP", "127.0.0.1", ["127.0.0.1"]],
    [
      "CIDRs and proxy-addr names, with spaces",
      "10.0.0.0/8, loopback, uniquelocal",
      ["10.0.0.0/8", "loopback", "uniquelocal"],
    ],
    ["an IPv6 CIDR and linklocal", "2001:db8::/32,linklocal", ["2001:db8::/32", "linklocal"]],
  ])("accepts %s", (_label, value, expected) => {
    expect(validateEnv({ DATABASE_URL, TRUST_PROXY: value }).TRUST_PROXY).toEqual(expected);
  });

  it.each(["true", "1", "0", "-1"])("refuses %s explaining hop counts and true", (value) => {
    const message = errorOf({ TRUST_PROXY: value });

    expect(message).toContain("not a hop count or true");
    expect(message).toContain("TRUST_PROXY");
  });

  it.each(["abc", "10.0.0.0/99", ",", "127.0.0.1, secret-host"])("refuses %s", (value) => {
    const message = errorOf({ TRUST_PROXY: value });

    expect(message).toContain("comma-separated list of IPs, CIDRs");
    expect(message).not.toContain("secret-host");
  });

  it.each([
    "0.0.0.0/0",
    "::/0",
    "0.0.0.0/1,128.0.0.0/1",
    "10.0.0.0/7",
    "fc00::/6",
    "127.0.0.1, 192.0.0.0/2",
  ])("refuses the range %s as too broad", (value) => {
    const message = errorOf({ TRUST_PROXY: value });

    expect(message).toContain(
      "TRUST_PROXY must not trust ranges broader than /8 (IPv4) or /7 (IPv6)",
    );
  });

  it.each<[string, string[]]>([
    ["10.0.0.0/8", ["10.0.0.0/8"]],
    ["fc00::/7", ["fc00::/7"]],
  ])("accepts the shortest allowed prefix %s", (value, expected) => {
    expect(validateEnv({ DATABASE_URL, TRUST_PROXY: value }).TRUST_PROXY).toEqual(expected);
  });
});

describe("THROTTLE_KEY_SECRET", () => {
  it("is required in production, with a hint and without values", () => {
    const message = errorOf({ NODE_ENV: "production" });

    expect(message).toContain("THROTTLE_KEY_SECRET");
    expect(message).toContain("openssl rand -base64 32");
  });

  it.each(["development", "test"])("may be absent in %s", (nodeEnv) => {
    expect(validateEnv({ DATABASE_URL, NODE_ENV: nodeEnv }).THROTTLE_KEY_SECRET).toBeUndefined();
  });

  it.each(["development", "production"])(
    "refuses 31 characters in %s without echoing the value",
    (nodeEnv) => {
      const secret = `${"x".repeat(30)}Q`;
      const message = errorOf({ NODE_ENV: nodeEnv, THROTTLE_KEY_SECRET: secret });

      expect(message).toContain("THROTTLE_KEY_SECRET");
      expect(message).toContain("at least 32 characters");
      expect(message).not.toContain(secret);
    },
  );

  it.each(["development", "production"])("refuses a whitespace-only secret in %s", (nodeEnv) => {
    const message = errorOf({ NODE_ENV: nodeEnv, THROTTLE_KEY_SECRET: " ".repeat(32) });

    expect(message).toContain("THROTTLE_KEY_SECRET");
    expect(message).toContain("must not be only whitespace");
  });

  it("accepts 32 characters", () => {
    expect(validateEnv({ DATABASE_URL, THROTTLE_KEY_SECRET: SECRET_32 }).THROTTLE_KEY_SECRET).toBe(
      SECRET_32,
    );
  });
});

describe("readBootEnv", () => {
  it("validates the raw strings: defaults included", () => {
    const booted = readBootEnv({ DATABASE_URL, PORT: "4000" });

    expect(booted).toEqual({
      NODE_ENV: "development",
      PORT: 4000,
      DATABASE_URL,
      TRUST_PROXY: false,
    });
  });

  // The boot failure path, without Nest. Changes when plan 0016 publishes the terms.
  it.skipIf(CURRENT_TERMS_VERSION !== "draft")(
    "throws the assertDeployable message in production with the draft terms",
    () => {
      expect(() =>
        readBootEnv({ NODE_ENV: "production", DATABASE_URL, THROTTLE_KEY_SECRET: SECRET_32 }),
      ).toThrow('terms version "draft" cannot run in production');
    },
  );
});
