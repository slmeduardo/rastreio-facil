import { randomBytes } from "node:crypto";
import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnModuleInit,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { sql } from "drizzle-orm";
import { TooManyAttemptsException } from "../common/http-errors.js";
import { PeriodicTask } from "../common/periodic-task.js";
import type { Env } from "../config/env.js";
import { DatabaseService } from "../db/database.service.js";
import { THROTTLE_PURGE_EVERY_MS, THROTTLE_RULES, type ThrottleScope } from "./auth.constants.js";
import {
  INVALID_IP_KEY,
  ipThrottleKey,
  type ThrottleSubject,
  throttleKeyHash,
} from "./throttle-key.js";

let processSecret: string | undefined;

/**
 * The HMAC key of the counters. Production always configures it (env.ts refuses to boot without
 * it). Elsewhere, a missing value becomes one random secret per process, with a single warning:
 * rows live ~70 minutes at most, so a new secret at every boot has no practical effect.
 */
export function resolveThrottleKeySecret(
  configured: string | undefined,
  warn: (message: string) => void,
): string {
  if (configured !== undefined) return configured;
  if (processSecret === undefined) {
    processSecret = randomBytes(32).toString("base64");
    warn(
      "THROTTLE_KEY_SECRET is not set: using a random secret for this process (attempt counters restart at every boot). Production requires it.",
    );
  }
  return processSecret;
}

/**
 * Attempt limits in Postgres (rule 11), one fixed window per (scope, key). Every deadline uses the
 * database clock; the Node clock only schedules the purge.
 */
@Injectable()
export class ThrottleService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(ThrottleService.name);
  private readonly secret: string;
  private readonly purge = new PeriodicTask(
    () => this.purgeExpired(),
    THROTTLE_PURGE_EVERY_MS,
    this.logger,
  );

  constructor(
    private readonly database: DatabaseService,
    config: ConfigService<Env, true>,
  ) {
    this.secret = resolveThrottleKeySecret(
      config.get("THROTTLE_KEY_SECRET", { infer: true }),
      (message) => this.logger.warn(message),
    );
  }

  /**
   * Takes one attempt, before any password hash: a single atomic UPSERT, so simultaneous requests
   * never all pass the check. A new window starts when the old one is over; a blocked attempt does
   * not extend it, and `least` keeps the counter at `limit + 1` during a burst.
   * Throws `TooManyAttemptsException` past the limit.
   */
  async hit(scope: ThrottleScope, subject: ThrottleSubject): Promise<void> {
    const { limit, windowMinutes } = THROTTLE_RULES[scope];
    const keyHash = this.keyHash(scope, subject);
    const window = sql`make_interval(mins => ${windowMinutes})`;
    const [row] = await this.database.db.execute<{ attempts: number; retry_after_seconds: number }>(
      sql`insert into auth_throttles (scope, key_hash, attempts, expires_at)
        values (${scope}, ${keyHash}, 1, now() + ${window})
        on conflict (scope, key_hash) do update set
          attempts = case when auth_throttles.expires_at <= now() then 1
                          else least(auth_throttles.attempts + 1, ${limit + 1}::int) end,
          expires_at = case when auth_throttles.expires_at <= now() then now() + ${window}
                            else auth_throttles.expires_at end
        returning attempts,
          greatest(1, ceil(extract(epoch from expires_at - now())))::int as retry_after_seconds`,
    );
    if (!row) throw new Error("upsert returned no row");
    if (row.attempts > limit) {
      throw new TooManyAttemptsException(row.retry_after_seconds);
    }
  }

  /**
   * Takes one attempt in each scope, in order, each one stopping the next: a `429` in a scope gives
   * back the scopes already taken (so insisting on one locked key does not lock the earlier ones)
   * and never touches the following ones.
   */
  async hitAll(scopes: readonly ThrottleScope[], subject: ThrottleSubject): Promise<void> {
    const taken: ThrottleScope[] = [];
    for (const scope of scopes) {
      try {
        await this.hit(scope, subject);
      } catch (error: unknown) {
        if (error instanceof TooManyAttemptsException) {
          for (const done of taken) await this.refund(done, subject);
        }
        throw error;
      }
      taken.push(scope);
    }
  }

  /**
   * True when the key already used every attempt of the current window (the next `hit` would be
   * refused), without taking an attempt. Used to stop creating new login challenges for an admin
   * who reached the daily failed-code ceiling.
   */
  async isBlocked(scope: ThrottleScope, subject: ThrottleSubject): Promise<boolean> {
    const { limit } = THROTTLE_RULES[scope];
    const keyHash = this.keyHash(scope, subject);
    const [row] = await this.database.db.execute<{ attempts: number }>(
      sql`select attempts from auth_throttles
        where scope = ${scope} and key_hash = ${keyHash} and expires_at > now()`,
    );
    return row !== undefined && row.attempts >= limit;
  }

  /**
   * Gives back one attempt of the current window, in a single statement (both branches see the same
   * snapshot and exclude each other). An expired row with more than one attempt is left alone.
   */
  async refund(scope: ThrottleScope, subject: ThrottleSubject): Promise<void> {
    const keyHash = this.keyHash(scope, subject);
    await this.database.db.execute(
      sql`with gone as (
          delete from auth_throttles
          where scope = ${scope} and key_hash = ${keyHash} and attempts = 1
        )
        update auth_throttles set attempts = attempts - 1
        where scope = ${scope} and key_hash = ${keyHash} and attempts > 1 and expires_at > now()`,
    );
  }

  /** Deletes the counter of one key in one scope. */
  async clear(scope: ThrottleScope, subject: ThrottleSubject): Promise<void> {
    const keyHash = this.keyHash(scope, subject);
    await this.database.db.execute(
      sql`delete from auth_throttles where scope = ${scope} and key_hash = ${keyHash}`,
    );
  }

  /** Deletes every expired row (account deletion contract: no stale rows are kept). */
  async purgeExpired(): Promise<void> {
    await this.database.db.execute(sql`delete from auth_throttles where expires_at < now()`);
  }

  /** Purges at boot, then every `THROTTLE_PURGE_EVERY_MS` (a failure is logged, allowlist only). */
  async onModuleInit(): Promise<void> {
    await this.purge.start();
  }

  /** Before DatabaseService closes the pool (its `onApplicationShutdown` runs after this). */
  async beforeApplicationShutdown(): Promise<void> {
    await this.purge.stop();
  }

  private keyHash(scope: ThrottleScope, subject: ThrottleSubject): string {
    if (THROTTLE_RULES[scope].kind !== "email" && ipThrottleKey(subject.ip) === INVALID_IP_KEY) {
      // Never the value: only the fact.
      this.logger.warn("client IP is not an IP address");
    }
    return throttleKeyHash(this.secret, scope, subject);
  }
}
