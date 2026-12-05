import { FastifyAdapter } from "@nestjs/platform-fastify";
import { type Env, validateEnv } from "./config/env.js";

/**
 * The only entry point of the environment at boot (main.ts and test/test-app.ts): validates the raw
 * values once. Pure, so the boot failure path is testable without Nest.
 */
export function readBootEnv(raw: Record<string, string | undefined>): Env {
  return validateEnv(raw);
}

/**
 * The single place where the Fastify instance is configured, used by production and by the tests.
 * `trustProxy` is a constructor option: with `false`, `request.ip` (and `@Ip()`) is the socket
 * address; with a list, the client address from X-Forwarded-For when the socket is a listed proxy.
 */
export function createFastifyAdapter(env: Pick<Env, "TRUST_PROXY">): FastifyAdapter {
  return new FastifyAdapter({ trustProxy: env.TRUST_PROXY });
}
