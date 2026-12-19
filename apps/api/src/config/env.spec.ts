import { CURRENT_TERMS_VERSION } from "@rastreio/shared";
import { describe, expect, it } from "vitest";
import { readBootEnv } from "../app-setup.js";
import { assertDeployable, type Env, envSchema, validateEnv } from "./env.js";

const DATABASE_URL = "postgres://localhost:5432/rastreio";
const SECRET_32 = "s".repeat(32);
/** The raw values every valid env needs. */
const REQUIRED = {
  DATABASE_URL,
  MAIL_TRANSPORT: "console",
  PIX_PROVIDER: "fake",
  GEOCODER: "fake",
  RECEIPT_STORAGE: "local",
  NODE_ENV: "development",
};
const TERMS_PUBLISHED = "2027-01-01";
const MAIL_PROVIDER_REQUIRED = "a real mail provider is required in production (MAIL_TRANSPORT)";

const SUPPORT_EMAIL = "suporte@example.com";

function env(nodeEnv: Env["NODE_ENV"], mailTransport: Env["MAIL_TRANSPORT"] = "console"): Env {
  return {
    NODE_ENV: nodeEnv,
    PORT: 3000,
    DATABASE_URL,
    TRUST_PROXY: false,
    CORS_ORIGINS: [],
    ADMIN_ALLOWED_IPS: ["127.0.0.1"],
    APP_URL: "https://app.test",
    MAIL_TRANSPORT: mailTransport,
    SMTP_PORT: 465,
    PIX_PROVIDER: "fake",
    GEOCODER: "fake",
    RECEIPT_STORAGE: "local",
    RECEIPT_STORAGE_DIR: ".data/receipts",
    S3_REGION: "auto",
    SUPPORT_EMAIL,
  };
}

/** The error message of `validateEnv`, or undefined when the env is valid. */
function errorOf(raw: Record<string, string | undefined>): string | undefined {
  try {
    validateEnv({ ...REQUIRED, ...raw });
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

  it.each(["console", "memory"] as const)(
    "refuses production with the %s mail transport (published terms)",
    (transport) => {
      expect(() => assertDeployable(env("production", transport), TERMS_PUBLISHED)).toThrow(
        MAIL_PROVIDER_REQUIRED,
      );
    },
  );

  it.each(["development", "test"] as const)("accepts %s with the console transport", (nodeEnv) => {
    expect(() => assertDeployable(env(nodeEnv, "console"), TERMS_PUBLISHED)).not.toThrow();
  });

  it("refuses production without SUPPORT_EMAIL (published terms)", () => {
    expect(() =>
      assertDeployable({ ...env("production"), SUPPORT_EMAIL: undefined }, TERMS_PUBLISHED),
    ).toThrow("Invalid environment: SUPPORT_EMAIL is required in production");
  });

  it.each(["development", "test"] as const)("accepts %s without SUPPORT_EMAIL", (nodeEnv) => {
    expect(() =>
      assertDeployable({ ...env(nodeEnv), SUPPORT_EMAIL: undefined }, TERMS_PUBLISHED),
    ).not.toThrow();
  });
});

describe("SUPPORT_EMAIL", () => {
  it("is optional outside production", () => {
    expect(errorOf({})).toBeUndefined();
    expect(validateEnv(REQUIRED).SUPPORT_EMAIL).toBeUndefined();
  });

  it("is normalized like a signup email", () => {
    expect(validateEnv({ ...REQUIRED, SUPPORT_EMAIL: " Suporte@Example.COM " }).SUPPORT_EMAIL).toBe(
      "suporte@example.com",
    );
  });

  it.each([
    ["not an email", "support"],
    ["a non-ASCII address", "suporte@exemplo.com.bré"],
  ])("refuses %s, without echoing the value", (_label, value) => {
    const message = errorOf({ SUPPORT_EMAIL: value });
    expect(message).toContain("SUPPORT_EMAIL");
    expect(message).not.toContain(value);
  });
});

describe("APP_URL", () => {
  const SAFE = { ...REQUIRED, NODE_ENV: "development" };
  const PRODUCTION = {
    ...REQUIRED,
    NODE_ENV: "production",
    THROTTLE_KEY_SECRET: SECRET_32,
    CPF_HASH_SECRET: SECRET_32,
    ADMIN_ALLOWED_IPS: "203.0.113.10",
    TRUST_PROXY: "127.0.0.1",
  };

  /** The messages of the APP_URL issues of `envSchema`, without the boot locks. */
  function appUrlIssues(raw: Record<string, string | undefined>): string[] {
    const result = envSchema.safeParse(raw);
    if (result.success) return [];
    return result.error.issues
      .filter((issue) => issue.path.join(".") === "APP_URL")
      .map((issue) => issue.message);
  }

  it("defaults to the local Expo web app outside production", () => {
    expect(validateEnv(SAFE).APP_URL).toBe("http://localhost:8081");
  });

  it("accepts https://app.test in production (schema only)", () => {
    const result = envSchema.safeParse({ ...PRODUCTION, APP_URL: "https://app.test" });

    expect(result.success).toBe(true);
    expect(result.data?.APP_URL).toBe("https://app.test");
  });

  it.each([
    ["a trailing slash", "http://x.test/", "must be an origin only"],
    ["a path", "http://x.test/path", "must be an origin only"],
    ["a query", "http://x.test?q", "must be an origin only"],
    ["a value that is not a URL", "not a url", "must be an origin only"],
    ["an ftp: URL", "ftp://x.test", "must use http:// or https://"],
    ["a ws: URL", "ws://x.test", "must use http:// or https://"],
  ])("refuses %s without echoing the value", (_label, value, message) => {
    const issues = appUrlIssues({ ...SAFE, APP_URL: value });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain(message);
    expect(issues.join()).not.toContain(value);
  });

  it.each([
    ["http in production", "http://app.test"],
    ["absent in production", undefined],
  ])("refuses %s", (_label, value) => {
    const issues = appUrlIssues({ ...PRODUCTION, APP_URL: value });

    expect(issues).toEqual(["required in production, with https://"]);
  });
});

describe("CORS_ORIGINS", () => {
  const SAFE = { ...REQUIRED, NODE_ENV: "development" };
  const PRODUCTION = {
    ...REQUIRED,
    NODE_ENV: "production",
    THROTTLE_KEY_SECRET: SECRET_32,
    CPF_HASH_SECRET: SECRET_32,
    ADMIN_ALLOWED_IPS: "203.0.113.10",
    APP_URL: "https://app.test",
    TRUST_PROXY: "127.0.0.1",
  };

  /** The messages of the CORS_ORIGINS issues of `envSchema`, without the boot locks. */
  function corsIssues(raw: Record<string, string | undefined>): string[] {
    const result = envSchema.safeParse(raw);
    if (result.success) return [];
    return result.error.issues
      .filter((issue) => issue.path.join(".") === "CORS_ORIGINS")
      .map((issue) => issue.message);
  }

  it.each<[string, string | undefined, string[]]>([
    ["absent", undefined, []],
    ["empty", "", []],
    ["only commas and spaces", " , ,, ", []],
    [
      "two items with spaces",
      " http://localhost:8081 , https://a.test ",
      ["http://localhost:8081", "https://a.test"],
    ],
  ])("accepts %s", (_label, value, expected) => {
    expect(validateEnv({ ...SAFE, CORS_ORIGINS: value }).CORS_ORIGINS).toEqual(expected);
  });

  it.each([
    ["a trailing slash", "http://x.test/", "must be an origin only"],
    ["a path", "http://x.test/path", "must be an origin only"],
    ["a query", "http://x.test?q", "must be an origin only"],
    ["uppercase in the host", "https://App.test", "must be an origin only"],
    ["the default port", "https://a.test:443", "must be an origin only"],
    ["a lone *", "*", "must not contain *"],
    ["* inside the host", "https://*.a.test", "must not contain *"],
    ["null", "null", "must not be null"],
    ["an ftp: URL", "ftp://x.test", "must use http:// or https://"],
    ["a value that is not a URL", "not a url", "must be an origin only"],
  ])("refuses %s, pointing to the item without echoing it", (_label, value, message) => {
    const issues = corsIssues({ ...SAFE, CORS_ORIGINS: `http://localhost:8081,${value}` });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("CORS_ORIGINS item 2");
    expect(issues[0]).toContain(message);
    // `*` and `null` are named by the message itself; every other value must not appear.
    if (value !== "*" && value !== "null") expect(issues.join()).not.toContain(value);
  });

  it("refuses an http:// item among https:// ones in production (rule 12)", () => {
    const issues = corsIssues({
      ...PRODUCTION,
      CORS_ORIGINS: "https://a.test,http://b.test,https://c.test",
    });

    expect(issues).toEqual(["CORS_ORIGINS item 2 must use https:// in production"]);
  });

  it("accepts only https:// items in production (schema only)", () => {
    const result = envSchema.safeParse({
      ...PRODUCTION,
      CORS_ORIGINS: "https://a.test,https://b.test",
    });

    expect(result.success).toBe(true);
    expect(result.data?.CORS_ORIGINS).toEqual(["https://a.test", "https://b.test"]);
  });

  it("accepts http://localhost:8081 outside production", () => {
    expect(corsIssues({ ...SAFE, CORS_ORIGINS: "http://localhost:8081" })).toEqual([]);
  });
});

describe("ADMIN_ALLOWED_IPS", () => {
  const SAFE = { ...REQUIRED, NODE_ENV: "development" };
  const PRODUCTION = {
    ...REQUIRED,
    NODE_ENV: "production",
    THROTTLE_KEY_SECRET: SECRET_32,
    CPF_HASH_SECRET: SECRET_32,
    APP_URL: "https://app.test",
    TRUST_PROXY: "127.0.0.1",
  };

  function allowedIpsIssues(raw: Record<string, string | undefined>): string[] {
    const result = envSchema.safeParse(raw);
    if (result.success) return [];
    return result.error.issues
      .filter((issue) => issue.path.join(".") === "ADMIN_ALLOWED_IPS")
      .map((issue) => issue.message);
  }

  it.each<[string, string | undefined, string[]]>([
    ["absent", undefined, []],
    ["empty", "", []],
    ["only commas and spaces", " , ,, ", []],
    ["one IPv4", "203.0.113.10", ["203.0.113.10"]],
    [
      "IPs and CIDRs with spaces",
      " 127.0.0.1 , 10.0.0.0/8 , 2001:db8::/32 ",
      ["127.0.0.1", "10.0.0.0/8", "2001:db8::/32"],
    ],
  ])("accepts %s", (_label, value, expected) => {
    expect(validateEnv({ ...SAFE, ADMIN_ALLOWED_IPS: value }).ADMIN_ALLOWED_IPS).toEqual(expected);
  });

  it.each([
    ["not an IP", "panel.example.com"],
    ["a bad prefix", "10.0.0.0/33"],
    ["an IPv6 prefix over 128", "2001:db8::/129"],
    ["an empty address", "/24"],
    ["an IPv4 /0 catch-all", "0.0.0.0/0"],
    ["an IPv6 /0 catch-all", "::/0"],
  ])("refuses %s, pointing to the item without echoing it", (_label, value) => {
    const issues = allowedIpsIssues({ ...SAFE, ADMIN_ALLOWED_IPS: `127.0.0.1,${value}` });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("ADMIN_ALLOWED_IPS item 2");
    expect(issues[0]).toContain("comma-separated list of IPs and CIDRs");
    expect(issues.join()).not.toContain(value);
  });

  it.each(["0.0.0.0/0", "::/0"])("refuses the /0 catch-all in production too (%s)", (value) => {
    const issues = allowedIpsIssues({ ...PRODUCTION, ADMIN_ALLOWED_IPS: value });

    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain("ADMIN_ALLOWED_IPS item 1");
  });

  it.each([undefined, ""])("is required and non-empty in production (%s)", (value) => {
    expect(allowedIpsIssues({ ...PRODUCTION, ADMIN_ALLOWED_IPS: value })).toEqual([
      "required and non-empty in production (comma-separated IPs or CIDRs)",
    ]);
  });

  it("accepts a non-empty list in production", () => {
    const result = envSchema.safeParse({ ...PRODUCTION, ADMIN_ALLOWED_IPS: "203.0.113.0/24" });

    expect(result.success).toBe(true);
    expect(result.data?.ADMIN_ALLOWED_IPS).toEqual(["203.0.113.0/24"]);
  });
});

describe("MAIL_TRANSPORT", () => {
  it("is required, pointing to .env.example", () => {
    expect(() => validateEnv({ ...REQUIRED, MAIL_TRANSPORT: undefined })).toThrow(
      "required: use `console` on a local machine (see .env.example)",
    );
  });

  it("refuses an unknown transport", () => {
    expect(() => validateEnv({ ...REQUIRED, MAIL_TRANSPORT: "sendmail" })).toThrow(
      "must be console, memory or smtp",
    );
  });

  it.each(["console", "memory"])("accepts %s in the schema", (transport) => {
    expect(validateEnv({ ...REQUIRED, MAIL_TRANSPORT: transport }).MAIL_TRANSPORT).toBe(transport);
  });
});

describe("PIX_PROVIDER", () => {
  const LOCAL_DEV_REQUIRED = "PIX_PROVIDER=fake requires NODE_ENV=development or test";

  it("is required, pointing to .env.example", () => {
    expect(errorOf({ PIX_PROVIDER: undefined })).toContain(
      "required: use `fake` on a local machine (see .env.example)",
    );
  });

  it("refuses fake without an explicit NODE_ENV", () => {
    expect(errorOf({ NODE_ENV: undefined })).toContain(LOCAL_DEV_REQUIRED);
  });

  it("refuses fake with a remote database, without echoing the URL", () => {
    const message = errorOf({ DATABASE_URL: "postgres://db.example.com:5432/rastreio" });

    expect(message).toContain(LOCAL_DEV_REQUIRED);
    expect(message).not.toContain("db.example.com");
  });

  it("refuses fake in production", () => {
    const message = errorOf({
      NODE_ENV: "production",
      THROTTLE_KEY_SECRET: SECRET_32,
      CPF_HASH_SECRET: SECRET_32,
      ADMIN_ALLOWED_IPS: "203.0.113.10",
      APP_URL: "https://app.test",
      TRUST_PROXY: "127.0.0.1",
    });

    expect(message).toContain("a real Pix provider is required in production");
  });

  it("reports every violated production lock at once", () => {
    let message = "";
    try {
      assertDeployable(env("production"), "draft");
    } catch (error: unknown) {
      if (error instanceof Error) message = error.message;
    }

    expect(message).toContain('terms version "draft"');
    expect(message).toContain(MAIL_PROVIDER_REQUIRED);
    expect(message).toContain("a real Pix provider is required in production (PIX_PROVIDER)");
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
    expect(validateEnv({ ...REQUIRED, TRUST_PROXY: value }).TRUST_PROXY).toEqual(expected);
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
    expect(validateEnv({ ...REQUIRED, TRUST_PROXY: value }).TRUST_PROXY).toEqual(expected);
  });

  const PRODUCTION = {
    ...REQUIRED,
    NODE_ENV: "production",
    THROTTLE_KEY_SECRET: SECRET_32,
    CPF_HASH_SECRET: SECRET_32,
    ADMIN_ALLOWED_IPS: "203.0.113.10",
    APP_URL: "https://app.test",
  };

  it.each([undefined, "false"])(
    "AC-23.6 refuses production with TRUST_PROXY=%s and cites TRUST_PROXY",
    (value) => {
      const result = envSchema.safeParse({ ...PRODUCTION, TRUST_PROXY: value });
      expect(result.success).toBe(false);
      if (result.success) return;
      const issues = result.error.issues.filter((issue) => issue.path.join(".") === "TRUST_PROXY");
      expect(issues).toHaveLength(1);
      expect(issues[0]?.message).toContain("TRUST_PROXY");
    },
  );

  it("AC-23.6 accepts production with an explicit TRUST_PROXY list", () => {
    const result = envSchema.safeParse({ ...PRODUCTION, TRUST_PROXY: "127.0.0.1" });
    expect(result.success).toBe(true);
    expect(result.data?.TRUST_PROXY).toEqual(["127.0.0.1"]);
  });
});

describe("THROTTLE_KEY_SECRET", () => {
  it("is required in production, with a hint and without values", () => {
    const message = errorOf({ NODE_ENV: "production" });

    expect(message).toContain("THROTTLE_KEY_SECRET");
    expect(message).toContain("openssl rand -hex 32");
  });

  it.each(["development", "test"])("may be absent in %s", (nodeEnv) => {
    expect(validateEnv({ ...REQUIRED, NODE_ENV: nodeEnv }).THROTTLE_KEY_SECRET).toBeUndefined();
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
    expect(validateEnv({ ...REQUIRED, THROTTLE_KEY_SECRET: SECRET_32 }).THROTTLE_KEY_SECRET).toBe(
      SECRET_32,
    );
  });
});

describe("CPF_HASH_SECRET", () => {
  it("is required in production, with a hint and without values", () => {
    const message = errorOf({ NODE_ENV: "production", THROTTLE_KEY_SECRET: SECRET_32 });

    expect(message).toContain("CPF_HASH_SECRET");
    expect(message).toContain("openssl rand -hex 32");
  });

  it.each(["development", "test"])("may be absent in %s", (nodeEnv) => {
    expect(validateEnv({ ...REQUIRED, NODE_ENV: nodeEnv }).CPF_HASH_SECRET).toBeUndefined();
  });

  it.each(["development", "production"])(
    "refuses 31 characters in %s without echoing the value",
    (nodeEnv) => {
      const secret = `${"x".repeat(30)}Q`;
      const message = errorOf({
        NODE_ENV: nodeEnv,
        THROTTLE_KEY_SECRET: SECRET_32,
        CPF_HASH_SECRET: secret,
      });

      expect(message).toContain("CPF_HASH_SECRET");
      expect(message).toContain("at least 32 characters");
      expect(message).not.toContain(secret);
    },
  );

  it.each(["development", "production"])("refuses a whitespace-only secret in %s", (nodeEnv) => {
    const message = errorOf({
      NODE_ENV: nodeEnv,
      THROTTLE_KEY_SECRET: SECRET_32,
      CPF_HASH_SECRET: " ".repeat(32),
    });

    expect(message).toContain("CPF_HASH_SECRET");
    expect(message).toContain("must not be only whitespace");
  });

  it("accepts 32 characters", () => {
    expect(validateEnv({ ...REQUIRED, CPF_HASH_SECRET: SECRET_32 }).CPF_HASH_SECRET).toBe(
      SECRET_32,
    );
  });
});

describe("real providers (AC-15.5)", () => {
  const PRODUCTION = {
    ...REQUIRED,
    NODE_ENV: "production",
    THROTTLE_KEY_SECRET: SECRET_32,
    CPF_HASH_SECRET: SECRET_32,
    ADMIN_ALLOWED_IPS: "203.0.113.10",
    APP_URL: "https://app.test",
    TRUST_PROXY: "127.0.0.1",
    SUPPORT_EMAIL,
  };
  const SMTP = {
    MAIL_TRANSPORT: "smtp",
    SMTP_HOST: "smtp.example.com",
    SMTP_PORT: "587",
    SMTP_USER: "smtp-user",
    SMTP_PASSWORD: "smtp-password-secret",
    MAIL_FROM: "Rastreio Fácil <no-reply@example.com>",
  };
  const S3 = {
    RECEIPT_STORAGE: "s3",
    S3_ENDPOINT: "https://storage.example.com",
    S3_BUCKET: "private-receipts",
    S3_ACCESS_KEY_ID: "access-key-id",
    S3_SECRET_ACCESS_KEY: "super-secret-access-key",
  };

  function issuesOf(raw: Record<string, string | undefined>): string[] {
    const result = envSchema.safeParse(raw);
    if (result.success) return [];
    return result.error.issues.map((issue) => issue.message);
  }

  it("AC-15.5 accepts complete smtp and s3 in production, defaulting SMTP_PORT and S3_REGION", () => {
    const result = envSchema.safeParse({ ...PRODUCTION, ...SMTP, ...S3, SMTP_PORT: undefined });

    expect(result.success).toBe(true);
    expect(result.data?.MAIL_TRANSPORT).toBe("smtp");
    expect(result.data?.SMTP_PORT).toBe(465);
    expect(result.data?.RECEIPT_STORAGE).toBe("s3");
    expect(result.data?.S3_REGION).toBe("auto");
  });

  it("AC-15.5 accepts smtp and s3 as real providers in production (only Pix and geocoder locks remain)", () => {
    const result = envSchema.safeParse({ ...PRODUCTION, ...SMTP, ...S3 });
    if (!result.success) throw new Error(result.error.message);

    let message = "";
    try {
      assertDeployable(result.data, TERMS_PUBLISHED);
    } catch (error: unknown) {
      if (error instanceof Error) message = error.message;
    }

    expect(message).toContain("a real Pix provider is required in production");
    expect(message).not.toContain(MAIL_PROVIDER_REQUIRED);
    expect(message).not.toContain("a real photo storage is required in production");
  });

  it.each([
    ["SMTP_HOST", "SMTP_HOST is required when MAIL_TRANSPORT=smtp"],
    ["SMTP_USER", "SMTP_USER is required when MAIL_TRANSPORT=smtp"],
    ["SMTP_PASSWORD", "SMTP_PASSWORD is required when MAIL_TRANSPORT=smtp"],
    ["MAIL_FROM", "MAIL_FROM is required when MAIL_TRANSPORT=smtp"],
  ])("AC-15.5 refuses smtp without %s, with the exact message and no values", (name, message) => {
    const messages = issuesOf({ ...REQUIRED, ...SMTP, [name]: undefined });

    expect(messages).toContain(message);
    const joined = messages.join("\n");
    expect(joined).not.toContain(SMTP.SMTP_PASSWORD);
    expect(joined).not.toContain(SMTP.SMTP_HOST);
    expect(joined).not.toContain(SMTP.SMTP_USER);
    expect(joined).not.toContain(SMTP.MAIL_FROM);
  });

  it.each([
    ["S3_ENDPOINT", "S3_ENDPOINT is required when RECEIPT_STORAGE=s3"],
    ["S3_BUCKET", "S3_BUCKET is required when RECEIPT_STORAGE=s3"],
    ["S3_ACCESS_KEY_ID", "S3_ACCESS_KEY_ID is required when RECEIPT_STORAGE=s3"],
    ["S3_SECRET_ACCESS_KEY", "S3_SECRET_ACCESS_KEY is required when RECEIPT_STORAGE=s3"],
  ])("AC-15.5 refuses s3 without %s, with the exact message and no values", (name, message) => {
    const messages = issuesOf({ ...REQUIRED, ...S3, [name]: undefined });

    expect(messages).toContain(message);
    const joined = messages.join("\n");
    expect(joined).not.toContain(S3.S3_ENDPOINT);
    expect(joined).not.toContain(S3.S3_BUCKET);
    expect(joined).not.toContain(S3.S3_ACCESS_KEY_ID);
    expect(joined).not.toContain(S3.S3_SECRET_ACCESS_KEY);
  });

  it("AC-15.5 refuses http:// S3_ENDPOINT in production without echoing the value", () => {
    const endpoint = "http://storage.example.com";
    const messages = issuesOf({ ...PRODUCTION, ...SMTP, ...S3, S3_ENDPOINT: endpoint });

    expect(messages).toContain("S3_ENDPOINT must use https in production");
    expect(messages.join("\n")).not.toContain(endpoint);
  });

  it("AC-15.5 accepts an S3_BUCKET with a single dot", () => {
    const result = envSchema.safeParse({
      ...REQUIRED,
      ...S3,
      S3_BUCKET: "receipts.prod",
    });

    expect(result.success).toBe(true);
  });

  it.each([
    ["userinfo", "https://user:super-secret@storage.example.com"],
    ["query", "https://storage.example.com?bucket=private"],
    ["fragment", "https://storage.example.com#private"],
  ])("AC-15.5 refuses S3_ENDPOINT with %s without echoing the value", (_label, endpoint) => {
    const messages = issuesOf({ ...PRODUCTION, ...SMTP, ...S3, S3_ENDPOINT: endpoint });

    expect(messages).toContain("S3_ENDPOINT must not have userinfo, query or fragment");
    expect(messages.join("\n")).not.toContain(endpoint);
  });

  it.each([
    ["a slash", "private/receipts"],
    ["two dots", "private..receipts"],
    ["a parent path", "../receipts"],
  ])("AC-15.5 refuses S3_BUCKET with %s without echoing the value", (_label, bucket) => {
    const messages = issuesOf({ ...REQUIRED, ...S3, S3_BUCKET: bucket });

    expect(messages).toContain("S3_BUCKET must not contain / or ..");
    expect(messages.join("\n")).not.toContain(bucket);
  });

  it("AC-15.5 accepts http:// S3_ENDPOINT outside production", () => {
    const result = envSchema.safeParse({
      ...REQUIRED,
      ...S3,
      S3_ENDPOINT: "http://127.0.0.1:9000",
    });

    expect(result.success).toBe(true);
  });

  it.each([
    "not-an-email",
    "Rastreio <>",
    "<no-reply@example.com>",
    "Rastreio <not-an-email>",
    "bad@exemplo.com.bré",
    "Rastreio Fácil <no-reply@example.com>\r\nBcc: other@example.com",
  ])("AC-15.5 refuses an invalid MAIL_FROM (%s) without echoing it", (value) => {
    const messages = issuesOf({ ...REQUIRED, ...SMTP, MAIL_FROM: value });

    expect(messages.join("\n")).toContain("MAIL_FROM must be an email address");
    expect(messages.join("\n")).not.toContain("other@example.com");
    if (!value.includes("\n")) expect(messages.join("\n")).not.toContain(value);
  });

  it.each(["no-reply@example.com", "Rastreio Fácil <no-reply@example.com>"])(
    "AC-15.5 accepts MAIL_FROM %s",
    (value) => {
      const result = envSchema.safeParse({ ...REQUIRED, ...SMTP, MAIL_FROM: value });

      expect(result.success).toBe(true);
    },
  );

  it("AC-15.5 refuses an invalid SMTP_PORT without echoing the value", () => {
    const messages = issuesOf({ ...REQUIRED, ...SMTP, SMTP_PORT: "70000" });

    expect(messages.join("\n")).toContain("SMTP_PORT must be a port number");
    expect(messages.join("\n")).not.toContain("70000");
  });
});

describe("readBootEnv", () => {
  it("validates the raw strings: defaults included, CORS_ORIGINS split into an array", () => {
    const booted = readBootEnv({
      ...REQUIRED,
      PORT: "4000",
      CORS_ORIGINS: "http://localhost:8081",
    });

    expect(booted).toEqual({
      NODE_ENV: "development",
      PORT: 4000,
      DATABASE_URL,
      TRUST_PROXY: false,
      CORS_ORIGINS: ["http://localhost:8081"],
      ADMIN_ALLOWED_IPS: [],
      APP_URL: "http://localhost:8081",
      MAIL_TRANSPORT: "console",
      SMTP_PORT: 465,
      PIX_PROVIDER: "fake",
      GEOCODER: "fake",
      RECEIPT_STORAGE: "local",
      RECEIPT_STORAGE_DIR: ".data/receipts",
      S3_REGION: "auto",
    });
  });

  // The boot failure path, without Nest. Changes when plan 0032 publishes the terms.
  it.skipIf(CURRENT_TERMS_VERSION !== "draft")(
    "throws the assertDeployable message in production with the draft terms",
    () => {
      expect(() =>
        readBootEnv({
          ...REQUIRED,
          NODE_ENV: "production",
          THROTTLE_KEY_SECRET: SECRET_32,
          CPF_HASH_SECRET: SECRET_32,
          ADMIN_ALLOWED_IPS: "203.0.113.10",
          APP_URL: "https://app.test",
          TRUST_PROXY: "127.0.0.1",
        }),
      ).toThrow('terms version "draft" cannot run in production');
    },
  );
});
