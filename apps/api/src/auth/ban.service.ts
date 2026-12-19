import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Env } from "../config/env.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { bannedCpfs, driverPayoutProfiles, sessions, users } from "../db/schema.js";
import { cpfHash } from "./cpf-hash.js";
import { resolveThrottleKeySecret } from "./throttle.service.js";

/** Same limit as `users_ban_reason_length`. */
export const BAN_REASON_MAX_LENGTH = 500;

/**
 * Bans an account (part 09; rule 11). Internal only: the support panel of part 12 calls it and
 * records the audit. A ban is final until a future support unban flow: the database refuses to
 * clear or change `banned_at` / `ban_reason` once set.
 */
@Injectable()
export class BanService {
  private readonly logger = new Logger(BanService.name);
  private readonly secret: string;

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
   * Sets `banned_at` and the reason, deletes every session and records the HMAC of the account's
   * CPF (if it already has a payout profile) in `banned_cpfs`, all in one transaction. Repeating
   * for an already banned account is a no-op; a deleted or unknown account is refused. Never log
   * the reason or the CPF.
   */
  async ban(userId: string, reason: string): Promise<void> {
    const trimmed = reason.trim();
    if (trimmed.length < 1 || trimmed.length > BAN_REASON_MAX_LENGTH) {
      throw new Error(`ban reason must have 1 to ${BAN_REASON_MAX_LENGTH} characters`);
    }
    await this.database.db.transaction(async (tx) => {
      const [user] = await tx
        .select({ id: users.id, bannedAt: users.bannedAt, deletedAt: users.deletedAt })
        .from(users)
        .where(eq(users.id, userId))
        .for("update");
      if (!user) throw new Error("account not found");
      if (user.bannedAt !== null) return;
      if (user.deletedAt !== null) throw new Error("cannot ban a deleted account");
      await tx
        .update(users)
        .set({ bannedAt: sql`now()`, banReason: trimmed })
        .where(and(eq(users.id, userId), isNull(users.bannedAt)));
      await tx.delete(sessions).where(eq(sessions.userId, userId));
      const [profile] = await tx
        .select({ cpf: driverPayoutProfiles.cpf })
        .from(driverPayoutProfiles)
        .where(eq(driverPayoutProfiles.driverId, userId));
      if (profile) {
        await tx
          .insert(bannedCpfs)
          .values({ cpfHash: this.hashCpf(profile.cpf), sourceUserId: userId })
          .onConflictDoNothing({ target: bannedCpfs.cpfHash });
      }
    });
  }

  /** True when the CPF (11 digits) is in `banned_cpfs`; the executor may be a transaction. */
  async isCpfBanned(executor: DbExecutor, cpf: string): Promise<boolean> {
    const [row] = await executor
      .select({ id: bannedCpfs.id })
      .from(bannedCpfs)
      .where(eq(bannedCpfs.cpfHash, this.hashCpf(cpf)))
      .limit(1);
    return row !== undefined;
  }

  private hashCpf(cpf: string): string {
    return cpfHash(this.secret, cpf);
  }
}
