import { isIP } from "node:net";
import { CURRENT_TERMS_VERSION, emailSchema } from "@rastreio/shared";
import { z } from "zod";
import { isLocalDatabaseUrl } from "./local-hosts.js";

/** Names that @fastify/proxy-addr expands to address ranges (a PaaS proxy often has a dynamic IP). */
const TRUST_PROXY_NAMES = new Set(["loopback", "linklocal", "uniquelocal"]);

const TRUST_PROXY_HOPS_OR_TRUE =
  "TRUST_PROXY must list the proxy addresses, not a hop count or true: with a number Fastify ignores X-Forwarded-For (every client would share the proxy's IP), and with true any client could choose its own IP";
const TRUST_PROXY_FORMAT =
  "TRUST_PROXY must be false or a comma-separated list of IPs, CIDRs, loopback, linklocal or uniquelocal";
const TRUST_PROXY_TOO_BROAD =
  "TRUST_PROXY must not trust ranges broader than /8 (IPv4) or /7 (IPv6): with a range that wide almost any client could choose its own IP, as with true";
const THROTTLE_KEY_SECRET_HINT = "generate one with `openssl rand -hex 32`";
const CPF_HASH_SECRET_HINT = "generate one with `openssl rand -hex 32`";
const ORIGIN_CANONICAL =
  "must be an origin only (scheme, host and optional port), without path, query, fragment or trailing slash";
const ORIGIN_SCHEME = "must use http:// or https://";
const APP_URL_PRODUCTION = "required in production, with https://";
const CORS_ORIGINS_WILDCARD =
  "must not contain *: the list is compared exactly, and a lone * would allow every site";
const CORS_ORIGINS_NULL = "must not be null (the origin of file:// pages and sandboxed iframes)";
const CORS_ORIGINS_PRODUCTION = "must use https:// in production";
const TRUST_PROXY_PRODUCTION =
  "TRUST_PROXY is required in production and must not be false: list the real proxy IPs/CIDRs (see docs/architecture/deploy.md)";
const ADMIN_ALLOWED_IPS_FORMAT = "must be a comma-separated list of IPs and CIDRs";
const ADMIN_ALLOWED_IPS_REQUIRED =
  "required and non-empty in production (comma-separated IPs or CIDRs)";
const MAIL_TRANSPORT_REQUIRED = "required: use `console` on a local machine (see .env.example)";
const MAIL_TRANSPORT_UNKNOWN = "must be console, memory or smtp (see .env.example)";
const MAIL_FROM_INVALID = 'MAIL_FROM must be an email address or "Name <email>"';
const SMTP_PORT_INVALID = "SMTP_PORT must be a port number between 1 and 65535";
const PIX_PROVIDER_REQUIRED = "required: use `fake` on a local machine (see .env.example)";
const PIX_PROVIDER_UNKNOWN = "must be fake (see .env.example)";
const GEOCODER_REQUIRED = "required: use `fake` on a local machine (see .env.example)";
const GEOCODER_UNKNOWN = "must be fake (see .env.example)";
const REAL_GEOCODER_REQUIRED = "a real address search is required in production (GEOCODER)";
export const FAKE_GEOCODER_REQUIRES_LOCAL_DEV =
  "GEOCODER=fake requires NODE_ENV=development or test, set explicitly, and a local DATABASE_URL";
const RECEIPT_STORAGE_REQUIRED = "required: use `local` on a local machine (see .env.example)";
const RECEIPT_STORAGE_UNKNOWN = "must be local or s3 (see .env.example)";
const S3_ENDPOINT_INVALID = "S3_ENDPOINT must be an http:// or https:// URL";
const S3_ENDPOINT_DISALLOWED_PARTS = "S3_ENDPOINT must not have userinfo, query or fragment";
const S3_BUCKET_INVALID = "S3_BUCKET must not contain / or ..";
const S3_ENDPOINT_HTTPS_PRODUCTION = "S3_ENDPOINT must use https in production";
const REAL_RECEIPT_STORAGE_REQUIRED =
  "a real photo storage is required in production (RECEIPT_STORAGE)";
export const LOCAL_STORAGE_REQUIRES_LOCAL_DEV =
  "RECEIPT_STORAGE=local requires NODE_ENV=development or test, set explicitly, and a local DATABASE_URL";
const DRAFT_TERMS_REFUSED = 'terms version "draft" cannot run in production';
const MAIL_PROVIDER_REQUIRED = "a real mail provider is required in production (MAIL_TRANSPORT)";
const SUPPORT_EMAIL_REQUIRED = "SUPPORT_EMAIL is required in production";
const REAL_PIX_PROVIDER_REQUIRED = "a real Pix provider is required in production (PIX_PROVIDER)";
export const FAKE_PIX_REQUIRES_LOCAL_DEV =
  "PIX_PROVIDER=fake requires NODE_ENV=development or test, set explicitly, and a local DATABASE_URL";

/** Outside production, links in emails point to the Expo web app of `pnpm web`. */
export const DEFAULT_APP_URL = "http://localhost:8081";

/**
 * Mail transports for a local machine and the tests only: `assertDeployable` refuses them in
 * production. `smtp` (part 15) is the real transport.
 */
export const DEV_MAIL_TRANSPORTS = ["console", "memory"] as const;

export const MAIL_TRANSPORT_NAMES = ["console", "memory", "smtp"] as const;
export const RECEIPT_STORAGE_NAMES = ["local", "s3"] as const;

/** `Name <addr@domain>` or a bare address, validated as an email; never echoes the value. */
function isValidMailFrom(value: string): boolean {
  const trimmed = value.trim();
  const angled = /^(.*?)\s*<([^<>]+)>$/.exec(trimmed);
  if (angled !== null) {
    const name = (angled[1] ?? "").trim();
    const address = angled[2] ?? "";
    if (name.length === 0 || /[\r\n<>]/.test(name)) return false;
    return emailSchema.safeParse(address).success;
  }
  return emailSchema.safeParse(trimmed).success;
}

function isMissing(value: string | undefined): boolean {
  return value === undefined || value.trim() === "";
}

/** Every accepted `PIX_PROVIDER`; the database check `pix_charges_provider_valid` lists the same. */
export const PIX_PROVIDER_NAMES = ["fake"] as const;
export type PixProviderName = (typeof PIX_PROVIDER_NAMES)[number];

/** Providers that move no real money: `assertDeployable` refuses them in production. */
export const SIMULATED_PIX_PROVIDERS: readonly PixProviderName[] = ["fake"];

/**
 * Positive sign of a local development machine, required by the simulated Pix provider. `nodeEnv`
 * must be the value actually set, not the schema default.
 */
export function isLocalDev(nodeEnv: unknown, databaseUrl: string): boolean {
  return (nodeEnv === "development" || nodeEnv === "test") && isLocalDatabaseUrl(databaseUrl);
}

/**
 * Shortest CIDR prefix accepted per IP family. A broader range (down to `/0`) would trust almost any
 * client to choose its own IP through X-Forwarded-For, the same as `true`.
 */
const TRUST_PROXY_MIN_PREFIX = { 4: 8, 6: 7 } as const;

type TrustProxyItemCheck = "ok" | "invalid" | "too_broad";

/** One TRUST_PROXY item: an IP, a CIDR within the size of its family, or a proxy-addr name. */
function checkTrustProxyItem(item: string): TrustProxyItemCheck {
  if (TRUST_PROXY_NAMES.has(item) || isIP(item) !== 0) return "ok";
  const slash = item.indexOf("/");
  if (slash === -1) return "invalid";
  const family = isIP(item.slice(0, slash));
  const prefix = item.slice(slash + 1);
  if ((family !== 4 && family !== 6) || !/^\d{1,3}$/.test(prefix)) return "invalid";
  const bits = Number(prefix);
  if (bits > (family === 4 ? 32 : 128)) return "invalid";
  return bits < TRUST_PROXY_MIN_PREFIX[family] ? "too_broad" : "ok";
}

/**
 * `false` (request.ip is the socket address) or the list of trusted proxies (decision 9 of plan
 * 0004). Messages never echo the value.
 */
const trustProxySchema = z
  .string()
  .default("false")
  .transform((value, ctx): false | string[] => {
    const trimmed = value.trim();
    if (trimmed === "false") return false;
    if (trimmed === "true" || /^[+-]?\d+$/.test(trimmed)) {
      ctx.addIssue({ code: "custom", message: TRUST_PROXY_HOPS_OR_TRUE });
      return z.NEVER;
    }
    const items = trimmed
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
    const checks = items.map(checkTrustProxyItem);
    if (items.length === 0 || checks.includes("invalid")) {
      ctx.addIssue({ code: "custom", message: TRUST_PROXY_FORMAT });
      return z.NEVER;
    }
    if (checks.includes("too_broad")) {
      ctx.addIssue({ code: "custom", message: TRUST_PROXY_TOO_BROAD });
      return z.NEVER;
    }
    return items;
  });

/** One ADMIN_ALLOWED_IPS item: an IP or an IP/prefix CIDR, never a `/0` catch-all. */
function checkAllowedIpItem(item: string): boolean {
  const slash = item.indexOf("/");
  if (slash === -1) return isIP(item) !== 0;
  const address = item.slice(0, slash);
  const prefix = item.slice(slash + 1);
  const family = isIP(address);
  if (family === 0 || !/^\d{1,3}$/.test(prefix)) return false;
  const bits = Number(prefix);
  return bits >= 1 && bits <= (family === 4 ? 32 : 128);
}

/**
 * IPs and CIDRs allowed to call the support panel (part 12), comma-separated. Empty (the default)
 * is accepted outside production and means loopback only (`127.0.0.1` / `::1`); production requires
 * a non-empty list. `/0` is always refused: it would allow every address. A value outside the list
 * answers `404`. Messages point to the item by position, never echo it.
 */
const adminAllowedIpsSchema = z
  .string()
  .default("")
  .transform((value, ctx): string[] => {
    const items = value
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
    items.forEach((item, index) => {
      if (!checkAllowedIpItem(item)) {
        ctx.addIssue({
          code: "custom",
          message: `ADMIN_ALLOWED_IPS item ${index + 1} ${ADMIN_ALLOWED_IPS_FORMAT}`,
        });
      }
    });
    return items;
  });

export type OriginCheck = "ok" | "wildcard" | "null" | "not_canonical" | "bad_scheme";

/**
 * One CORS_ORIGINS item: the exact `Origin` a browser sends (`URL.parse(item)?.origin === item`),
 * http or https. `*` anywhere is refused: alone it becomes `Access-Control-Allow-Origin: *`, and
 * inside the host (`https://*.a.test`) it is canonical but never matches (@fastify/cors compares by
 * equality).
 */
export function checkOrigin(item: string): OriginCheck {
  if (item.includes("*")) return "wildcard";
  if (item === "null") return "null";
  const url = URL.parse(item);
  if (url?.origin !== item) return "not_canonical";
  return url.protocol === "http:" || url.protocol === "https:" ? "ok" : "bad_scheme";
}

const ORIGIN_CHECK_MESSAGES: Record<Exclude<OriginCheck, "ok">, string> = {
  wildcard: CORS_ORIGINS_WILDCARD,
  null: CORS_ORIGINS_NULL,
  not_canonical: ORIGIN_CANONICAL,
  bad_scheme: ORIGIN_SCHEME,
};

/**
 * Origins allowed to call the API from a browser (plan 0007), comma-separated. Empty (the default)
 * means CORS off, never "allow all". Messages point to the item by position, never echo it.
 */
const corsOriginsSchema = z
  .string()
  .default("")
  .transform((value, ctx): string[] => {
    const items = value
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
    items.forEach((item, index) => {
      const check = checkOrigin(item);
      if (check !== "ok") {
        ctx.addIssue({
          code: "custom",
          message: `CORS_ORIGINS item ${index + 1} ${ORIGIN_CHECK_MESSAGES[check]}`,
        });
      }
    });
    return items;
  });

/** Environment contract. The API refuses to boot if any value is missing or invalid. */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.url(),
    TRUST_PROXY: trustProxySchema,
    CORS_ORIGINS: corsOriginsSchema,
    /** Support panel IP allowlist (part 12): IPs/CIDRs; empty outside production = loopback only. */
    ADMIN_ALLOWED_IPS: adminAllowedIpsSchema,
    /**
     * HMAC key of the attempt counters (auth_throttles). Required in production; elsewhere a missing
     * value becomes a random secret per process (see throttle.service.ts).
     */
    THROTTLE_KEY_SECRET: z
      .string()
      .min(32, { message: `must have at least 32 characters (${THROTTLE_KEY_SECRET_HINT})` })
      .refine((value) => value.trim() !== "", {
        message: `must not be only whitespace (${THROTTLE_KEY_SECRET_HINT})`,
      })
      .optional(),
    /**
     * HMAC key of `banned_cpfs` (auth/ban.service.ts). Dedicated so rotating the attempt-counter
     * secret does not invalidate the hashes. Required in production; elsewhere a missing value
     * becomes a random secret per process (see auth/cpf-hash.ts). Never rotate without re-hashing
     * `banned_cpfs`.
     */
    CPF_HASH_SECRET: z
      .string()
      .min(32, { message: `must have at least 32 characters (${CPF_HASH_SECRET_HINT})` })
      .refine((value) => value.trim() !== "", {
        message: `must not be only whitespace (${CPF_HASH_SECRET_HINT})`,
      })
      .optional(),
    /**
     * Origin of the app that opens the links sent by email (`<APP_URL>/reset-password#token=…`).
     * Canonical (`new URL(v).origin === v`), http or https only; https and required in production.
     */
    APP_URL: z
      .url({ message: ORIGIN_CANONICAL, abort: true })
      .refine((value) => URL.parse(value)?.origin === value, { message: ORIGIN_CANONICAL })
      .refine(
        (value) => {
          const protocol = URL.parse(value)?.protocol;
          return protocol === "http:" || protocol === "https:";
        },
        { message: ORIGIN_SCHEME },
      )
      .optional(),
    /**
     * No default (decision 10 of plan 0005): `console` writes valid password reset links to the log,
     * so only whoever chose it explicitly gets it.
     */
    MAIL_TRANSPORT: z.enum(MAIL_TRANSPORT_NAMES, {
      error: (issue) =>
        issue.input === undefined ? MAIL_TRANSPORT_REQUIRED : MAIL_TRANSPORT_UNKNOWN,
    }),
    /** Required with `MAIL_TRANSPORT=smtp`; never echoed in error messages. */
    SMTP_HOST: z.string().optional(),
    /** 465 uses direct TLS; any other port requires STARTTLS. */
    SMTP_PORT: z.coerce
      .number({ error: SMTP_PORT_INVALID })
      .int({ error: SMTP_PORT_INVALID })
      .min(1, { error: SMTP_PORT_INVALID })
      .max(65535, { error: SMTP_PORT_INVALID })
      .default(465),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    /** `Name <address@domain>` or only the address, validated as an email. */
    MAIL_FROM: z.string().optional(),
    /** No default: whoever gets the simulated provider chose it explicitly. */
    PIX_PROVIDER: z.enum(PIX_PROVIDER_NAMES, {
      error: (issue) => (issue.input === undefined ? PIX_PROVIDER_REQUIRED : PIX_PROVIDER_UNKNOWN),
    }),
    /** No default; `fake` is a fixed catalog, for a local machine only. */
    GEOCODER: z.enum(["fake"], {
      error: (issue) => (issue.input === undefined ? GEOCODER_REQUIRED : GEOCODER_UNKNOWN),
    }),
    /** No default; `local` writes the receipt photos to this machine's disk, `s3` to a bucket. */
    RECEIPT_STORAGE: z.enum(RECEIPT_STORAGE_NAMES, {
      error: (issue) =>
        issue.input === undefined ? RECEIPT_STORAGE_REQUIRED : RECEIPT_STORAGE_UNKNOWN,
    }),
    /** Folder of the `local` storage, relative to where the API runs. */
    RECEIPT_STORAGE_DIR: z.string().min(1).default(".data/receipts"),
    /** Path-style S3-compatible endpoint; required with `RECEIPT_STORAGE=s3`, https in production. */
    S3_ENDPOINT: z
      .url({ message: S3_ENDPOINT_INVALID })
      .refine(
        (value) => {
          const protocol = URL.parse(value)?.protocol;
          return protocol === "http:" || protocol === "https:";
        },
        { message: S3_ENDPOINT_INVALID },
      )
      .refine(
        (value) => {
          const url = URL.parse(value);
          if (url === null) return false;
          const authority = value.slice(url.protocol.length + 2).split(/[/?#]/, 1)[0] ?? "";
          return (
            url.username === "" &&
            url.password === "" &&
            !authority.includes("@") &&
            !value.includes("?") &&
            !value.includes("#")
          );
        },
        { message: S3_ENDPOINT_DISALLOWED_PARTS },
      )
      .optional(),
    S3_REGION: z.string().trim().min(1, { message: "S3_REGION must not be empty" }).default("auto"),
    S3_BUCKET: z
      .string()
      .refine((value) => !value.includes("/") && !value.includes(".."), {
        message: S3_BUCKET_INVALID,
      })
      .optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    /**
     * Monitored support address, quoted in the account deletion email (decision 6 of plan 0008).
     * Same rules as a signup email (ASCII, lowercase). Optional outside production; required by
     * `assertDeployable`. Without it, the email points to the address published in the terms.
     */
    SUPPORT_EMAIL: emailSchema.optional(),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.THROTTLE_KEY_SECRET === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["THROTTLE_KEY_SECRET"],
        message: `required in production (${THROTTLE_KEY_SECRET_HINT})`,
      });
    }
    if (env.NODE_ENV === "production" && env.CPF_HASH_SECRET === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["CPF_HASH_SECRET"],
        message: `required in production (${CPF_HASH_SECRET_HINT})`,
      });
    }
    if (
      env.NODE_ENV === "production" &&
      (env.APP_URL === undefined || !env.APP_URL.startsWith("https://"))
    ) {
      ctx.addIssue({ code: "custom", path: ["APP_URL"], message: APP_URL_PRODUCTION });
    }
    if (env.NODE_ENV === "production" && env.ADMIN_ALLOWED_IPS.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["ADMIN_ALLOWED_IPS"],
        message: ADMIN_ALLOWED_IPS_REQUIRED,
      });
    }
    if (env.NODE_ENV === "production" && env.TRUST_PROXY === false) {
      ctx.addIssue({
        code: "custom",
        path: ["TRUST_PROXY"],
        message: TRUST_PROXY_PRODUCTION,
      });
    }
    if (env.MAIL_TRANSPORT === "smtp") {
      const required = [
        ["SMTP_HOST", env.SMTP_HOST],
        ["SMTP_USER", env.SMTP_USER],
        ["SMTP_PASSWORD", env.SMTP_PASSWORD],
        ["MAIL_FROM", env.MAIL_FROM],
      ] as const;
      for (const [name, value] of required) {
        if (isMissing(value)) {
          ctx.addIssue({
            code: "custom",
            path: [name],
            message: `${name} is required when MAIL_TRANSPORT=smtp`,
          });
        }
      }
      if (
        !isMissing(env.MAIL_FROM) &&
        env.MAIL_FROM !== undefined &&
        !isValidMailFrom(env.MAIL_FROM)
      ) {
        ctx.addIssue({ code: "custom", path: ["MAIL_FROM"], message: MAIL_FROM_INVALID });
      }
    }
    if (env.RECEIPT_STORAGE === "s3") {
      const required = [
        ["S3_ENDPOINT", env.S3_ENDPOINT],
        ["S3_BUCKET", env.S3_BUCKET],
        ["S3_ACCESS_KEY_ID", env.S3_ACCESS_KEY_ID],
        ["S3_SECRET_ACCESS_KEY", env.S3_SECRET_ACCESS_KEY],
      ] as const;
      for (const [name, value] of required) {
        if (isMissing(value)) {
          ctx.addIssue({
            code: "custom",
            path: [name],
            message: `${name} is required when RECEIPT_STORAGE=s3`,
          });
        }
      }
    }
    if (
      env.NODE_ENV === "production" &&
      env.RECEIPT_STORAGE === "s3" &&
      !isMissing(env.S3_ENDPOINT) &&
      URL.parse(env.S3_ENDPOINT ?? "")?.protocol !== "https:"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["S3_ENDPOINT"],
        message: S3_ENDPOINT_HTTPS_PRODUCTION,
      });
    }
    if (env.NODE_ENV === "production") {
      env.CORS_ORIGINS.forEach((origin, index) => {
        if (!origin.startsWith("https://")) {
          ctx.addIssue({
            code: "custom",
            path: ["CORS_ORIGINS"],
            message: `CORS_ORIGINS item ${index + 1} ${CORS_ORIGINS_PRODUCTION}`,
          });
        }
      });
    }
  })
  .transform((env) => ({ ...env, APP_URL: env.APP_URL ?? DEFAULT_APP_URL }));

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  assertDeployable(result.data);
  // `config.NODE_ENV`, not the parsed one: the default `development` does not count.
  if (
    SIMULATED_PIX_PROVIDERS.includes(result.data.PIX_PROVIDER) &&
    !isLocalDev(config.NODE_ENV, result.data.DATABASE_URL)
  ) {
    throw new Error(`Invalid environment: ${FAKE_PIX_REQUIRES_LOCAL_DEV}`);
  }
  if (result.data.GEOCODER === "fake" && !isLocalDev(config.NODE_ENV, result.data.DATABASE_URL)) {
    throw new Error(`Invalid environment: ${FAKE_GEOCODER_REQUIRES_LOCAL_DEV}`);
  }
  if (
    result.data.RECEIPT_STORAGE === "local" &&
    !isLocalDev(config.NODE_ENV, result.data.DATABASE_URL)
  ) {
    throw new Error(`Invalid environment: ${LOCAL_STORAGE_REQUIRES_LOCAL_DEV}`);
  }
  return result.data;
}

/**
 * "Ready to deploy" locks, checked after the schema:
 * - nobody in production may accept terms that do not exist yet (section 13): with the `"draft"`
 *   version, the API refuses to boot until plan 0032 publishes the text;
 * - production needs a monitored support address (`SUPPORT_EMAIL`): whoever had the account deleted
 *   by someone else writes to it (decision 6 of plan 0008);
 * - production needs a real mail provider: `console` writes tokens to the log and `memory` sends
 *   nothing (decision 10 of plan 0005); `smtp` sends over TLS;
 * - production needs a real Pix provider: a simulated one marks loads as paid without money;
 * - production needs a real address search: the fake one is a fixed catalog;
 * - production needs a real photo storage: the local one is a folder of this machine; `s3` is
 *   accepted (https `S3_ENDPOINT` is checked by the schema).
 * Every violated lock goes into the same message.
 * `termsVersion` is a parameter only so tests can cover each lock on its own.
 */
export function assertDeployable(env: Env, termsVersion: string = CURRENT_TERMS_VERSION): void {
  if (env.NODE_ENV !== "production") return;
  const problems: string[] = [];
  if (termsVersion === "draft") problems.push(DRAFT_TERMS_REFUSED);
  if (env.SUPPORT_EMAIL === undefined) problems.push(SUPPORT_EMAIL_REQUIRED);
  if ((DEV_MAIL_TRANSPORTS as readonly string[]).includes(env.MAIL_TRANSPORT)) {
    problems.push(MAIL_PROVIDER_REQUIRED);
  }
  if (SIMULATED_PIX_PROVIDERS.includes(env.PIX_PROVIDER)) problems.push(REAL_PIX_PROVIDER_REQUIRED);
  if (env.GEOCODER === "fake") problems.push(REAL_GEOCODER_REQUIRED);
  if (env.RECEIPT_STORAGE === "local") problems.push(REAL_RECEIPT_STORAGE_REQUIRED);
  if (problems.length > 0) throw new Error(`Invalid environment: ${problems.join("; ")}`);
}
