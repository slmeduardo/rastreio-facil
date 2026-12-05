import { isIP } from "node:net";
import { CURRENT_TERMS_VERSION } from "@rastreio/shared";
import { z } from "zod";

/** Names that @fastify/proxy-addr expands to address ranges (a PaaS proxy often has a dynamic IP). */
const TRUST_PROXY_NAMES = new Set(["loopback", "linklocal", "uniquelocal"]);

const TRUST_PROXY_HOPS_OR_TRUE =
  "TRUST_PROXY must list the proxy addresses, not a hop count or true: with a number Fastify ignores X-Forwarded-For (every client would share the proxy's IP), and with true any client could choose its own IP";
const TRUST_PROXY_FORMAT =
  "TRUST_PROXY must be false or a comma-separated list of IPs, CIDRs, loopback, linklocal or uniquelocal";
const TRUST_PROXY_TOO_BROAD =
  "TRUST_PROXY must not trust ranges broader than /8 (IPv4) or /7 (IPv6): with a range that wide almost any client could choose its own IP, as with true";
const THROTTLE_KEY_SECRET_HINT = "generate one with `openssl rand -base64 32`";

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

/** Environment contract. The API refuses to boot if any value is missing or invalid. */
export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.url(),
    TRUST_PROXY: trustProxySchema,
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
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === "production" && env.THROTTLE_KEY_SECRET === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["THROTTLE_KEY_SECRET"],
        message: `required in production (${THROTTLE_KEY_SECRET_HINT})`,
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): Env {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    throw new Error(`Invalid environment variables:\n${z.prettifyError(result.error)}`);
  }
  assertDeployable(result.data);
  return result.data;
}

/**
 * Nobody in production may accept terms that do not exist yet (section 13): with the `"draft"`
 * version, the API refuses to boot until plan 0016 publishes the text.
 * `termsVersion` is a parameter only so tests can cover both sides.
 */
export function assertDeployable(env: Env, termsVersion: string = CURRENT_TERMS_VERSION): void {
  if (env.NODE_ENV === "production" && termsVersion === "draft") {
    throw new Error('Invalid environment: terms version "draft" cannot run in production');
  }
}
