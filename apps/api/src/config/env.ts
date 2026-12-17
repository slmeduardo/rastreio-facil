import { CURRENT_TERMS_VERSION } from "@rastreio/shared";
import { z } from "zod";

/** Environment contract. The API refuses to boot if any value is missing or invalid. */
export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.url(),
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
 * version, the API refuses to boot until plan 0015 publishes the text.
 * `termsVersion` is a parameter only so tests can cover both sides.
 */
export function assertDeployable(env: Env, termsVersion: string = CURRENT_TERMS_VERSION): void {
  if (env.NODE_ENV === "production" && termsVersion === "draft") {
    throw new Error('Invalid environment: terms version "draft" cannot run in production');
  }
}
