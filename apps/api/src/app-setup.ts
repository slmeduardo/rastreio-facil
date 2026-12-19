import { Logger, type NestApplicationOptions } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import type { ApiError } from "@rastreio/shared";
import { describeError } from "./common/safe-exception.filter.js";
import { type Env, validateEnv } from "./config/env.js";
import {
  RECEIPT_BODY_LIMIT,
  RECEIPT_PATH,
  TRACKING_POINTS_BODY_LIMIT,
  TRACKING_POINTS_PATH,
} from "./loads/tracking-limits.js";
import {
  keepRawBody,
  PIX_WEBHOOK_BODY_LIMIT,
  PIX_WEBHOOK_PATH,
} from "./payments/pix-webhook-body.js";

/**
 * The only entry point of the environment at boot (main.ts and test/test-app.ts): validates the raw
 * values once. Pure, so the boot failure path is testable without Nest.
 */
export function readBootEnv(raw: Record<string, string | undefined>): Env {
  return validateEnv(raw);
}

/**
 * The part of the Fastify reply the handler needs (fastify is not a direct dependency): the Node
 * response, written the way Fastify itself answers these errors without `frameworkErrors`
 * (`reply.send` takes route-generic arguments that a structural type cannot match).
 */
interface FrameworkErrorReply {
  raw: {
    writeHead(statusCode: number, headers: Record<string, string | number>): unknown;
    end(body: string): unknown;
  };
}

const frameworkErrorLogger = new Logger("FrameworkError");

/**
 * Headers written on every API response (part 16, AC-16.3): the API returns JSON only and is never
 * framed. `Strict-Transport-Security` is added only in production, so plain HTTP keeps working on
 * a local machine and the tests (rule 12). The server time (part 21, AC-21.1) rides the same hook
 * and `handleFrameworkError`, which bypasses every Fastify hook (plan 0007).
 */
export function securityHeaders(nodeEnv: Env["NODE_ENV"]): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  };
  if (nodeEnv === "production") {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }
  return headers;
}

/**
 * Errors of the Fastify router (`frameworkErrors`): malformed URL (`FST_ERR_BAD_URL`, 400), route
 * parameter too long (`FST_ERR_MAX_PARAM_LENGTH`, 414) and async constraint errors (5xx). Fastify
 * answers them with the context created before Nest installs its error handler, so the
 * `SafeExceptionFilter` never runs and the default body would echo the URL (plan 0007). This path
 * skips every hook too, so it writes the security headers and the server time itself (parts 16
 * and 21). A 4xx keeps its status
 * with `bad_request`; anything else is `500 internal_error`, logged by allowlist only
 * (`describeError`: never the message, which carries the URL).
 */
export function handleFrameworkError(
  error: unknown,
  _request: unknown,
  reply: FrameworkErrorReply,
  nodeEnv: Env["NODE_ENV"] = "development",
): void {
  const { status, body } = frameworkErrorResponse(error);
  const json = JSON.stringify(body);
  reply.raw.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(json),
    ...securityHeaders(nodeEnv),
    "x-server-time": String(Date.now()),
  });
  reply.raw.end(json);
}

function frameworkErrorResponse(error: unknown): { status: number; body: ApiError } {
  const status =
    typeof error === "object" && error !== null && "statusCode" in error
      ? error.statusCode
      : undefined;
  if (typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 499) {
    return { status, body: { code: "bad_request" } };
  }
  frameworkErrorLogger.error(describeError(error));
  return { status: 500, body: { code: "internal_error" } };
}

/**
 * The single place where the Fastify instance is configured, used by production and by the tests.
 * `trustProxy` is a constructor option: with `false`, `request.ip` (and `@Ip()`) is the socket
 * address; with a list, the client address from X-Forwarded-For when the socket is a listed proxy.
 * `frameworkErrors` replaces the Nest default, which runs Nest's security hook; this file now adds
 * the security headers and the server time itself on every response (see `securityHeaders`). Those
 * responses skip every hook (`onRequest`, `onSend`, `onResponse`): no CORS headers and no headers
 * from the hook, so `handleFrameworkError` writes them itself. The native `text/plain` parser is removed:
 * together with `APP_OPTIONS.bodyParser = false`, only `application/json` bodies are accepted
 * (plan 0007), so every other type, or a body without Content-Type, answers `415`.
 * Only the Pix webhook keeps the raw bytes of its body, with a lower limit (plan 0022); the point
 * uploads (plan 0026) and the receipt photo (plan 0028) have their own limit too.
 */
export function createFastifyAdapter(env: Pick<Env, "TRUST_PROXY" | "NODE_ENV">): FastifyAdapter {
  const adapter = new FastifyAdapter({
    trustProxy: env.TRUST_PROXY,
    frameworkErrors: (error: unknown, request: unknown, reply: FrameworkErrorReply) =>
      handleFrameworkError(error, request, reply, env.NODE_ENV),
  });
  adapter.getInstance().addHook("onSend", async (_request, reply, payload) => {
    for (const [name, value] of Object.entries(securityHeaders(env.NODE_ENV))) {
      reply.header(name, value);
    }
    reply.header("x-server-time", String(Date.now()));
    return payload;
  });
  adapter.getInstance().removeContentTypeParser("text/plain");
  adapter.getInstance().addHook("onRoute", (route) => {
    if (route.url === TRACKING_POINTS_PATH) route.bodyLimit = TRACKING_POINTS_BODY_LIMIT;
    if (route.url === RECEIPT_PATH) route.bodyLimit = RECEIPT_BODY_LIMIT;
    if (route.url !== PIX_WEBHOOK_PATH) return;
    route.bodyLimit = PIX_WEBHOOK_BODY_LIMIT;
    route.preParsing = keepRawBody;
  });
  return adapter;
}

/**
 * Options of the Nest application (main.ts and test/test-app.ts). `bodyParser: false`: Nest
 * registers neither its urlencoded nor its JSON parser, so a `<form method=post>` from another site
 * (urlencoded, multipart or text/plain, sent without preflight) gets `415` before any guard or
 * handler (rule 11). Fastify's native JSON parser stays.
 */
export const APP_OPTIONS = { bodyParser: false } as const satisfies NestApplicationOptions;

/**
 * The single place where the Nest application is configured, before `listen` (main.ts) or `init`
 * (test/test-app.ts). An empty `CORS_ORIGINS` never calls `enableCors` (the @fastify/cors default
 * is `origin: '*'`). The CORS hook runs on `onRequest`, before guards and the filter, so `401`,
 * `429` and the capacity `503` carry the CORS headers too; `Retry-After` is exposed so the web app
 * can read it (rule 11).
 */
export function configureApp(app: NestFastifyApplication, env: Pick<Env, "CORS_ORIGINS">): void {
  if (env.CORS_ORIGINS.length === 0) return;
  app.enableCors({
    origin: env.CORS_ORIGINS,
    methods: ["GET", "HEAD", "POST", "PATCH", "DELETE"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "x-admin-session",
      "x-installation-id",
      "x-app-platform",
      "x-app-version",
      "x-os-version",
    ],
    exposedHeaders: ["Retry-After", "x-server-time"],
    maxAge: 600,
    credentials: false,
    // With true, an OPTIONS without Origin answers `400 text/plain`, outside the ApiError contract.
    strictPreflight: false,
  });
}
