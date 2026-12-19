import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Env } from "../config/env.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { bannedCpfs, driverPayoutProfiles, sessions, users, withdrawals } from "../db/schema.js";
import { cpfHash, resolveCpfHashSecret } from "./cpf-hash.js";
import { DeviceService } from "./device.service.js";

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
    private readonly devices: DeviceService,
    config: ConfigService<Env, true>,
  ) {
    this.secret = resolveCpfHashSecret(config.get("CPF_HASH_SECRET", { infer: true }), (message) =>
      this.logger.warn(message),
    );
  }

  /**
   * Sets `banned_at` and the reason, deletes every session and records the HMAC of the account's
   * CPF (if it already has a payout profile and had a paid withdrawal) in `banned_cpfs`, all in one
   * transaction. Without a paid withdrawal the CPF is not banned, so a wrong CPF can be released
   * (part 22). Returns whether the ban changed the row: repeating for an already banned account is
   * a no-op and answers `false`; a deleted or unknown account is refused. Never log the reason or
   * the CPF.
   */
  async ban(userId: string, reason: string): Promise<boolean> {
    const trimmed = this.checkReason(reason);
    return this.database.db.transaction((tx) => this.banInTx(tx, userId, trimmed));
  }

  /**
   * Bans inside the caller's transaction (`ban` uses this too), locking the user row with
   * `FOR UPDATE` so a concurrent ban waits and then sees `banned_at` already set. Returns whether
   * this call changed the row; `false` means it was already banned. The caller can record its
   * audit row in the same transaction, so the ban and its record commit or roll back together.
   */
  async banInTx(executor: DbExecutor, userId: string, reason: string): Promise<boolean> {
    const trimmed = this.checkReason(reason);
    const [user] = await executor
      .select({ id: users.id, bannedAt: users.bannedAt, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    if (!user) throw new Error("account not found");
    if (user.bannedAt !== null) return false;
    if (user.deletedAt !== null) throw new Error("cannot ban a deleted account");
    const updated = await executor
      .update(users)
      .set({ bannedAt: sql`now()`, banReason: trimmed })
      .where(and(eq(users.id, userId), isNull(users.bannedAt)))
      .returning({ id: users.id });
    if (updated.length === 0) return false;
    await executor.delete(sessions).where(eq(sessions.userId, userId));
    const [profile] = await executor
      .select({ cpf: driverPayoutProfiles.cpf })
      .from(driverPayoutProfiles)
      .where(eq(driverPayoutProfiles.driverId, userId));
    if (profile) {
      // Only a CPF that actually received money is banned (part 22): the owner of a wrong CPF must
      // still be able to register it and withdraw.
      const [paid] = await executor
        .select({ id: withdrawals.id })
        .from(withdrawals)
        .where(and(eq(withdrawals.driverId, userId), eq(withdrawals.status, "paid")))
        .limit(1);
      if (paid) {
        await executor
          .insert(bannedCpfs)
          .values({ cpfHash: this.hashCpf(profile.cpf), sourceUserId: userId })
          .onConflictDoNothing({ target: bannedCpfs.cpfHash });
      }
    }
    // Devices seen on the account in the last 90 days are banned with it, in the same transaction.
    await this.devices.banForUser(executor, userId);
    return true;
  }

  private checkReason(reason: string): string {
    const trimmed = reason.trim();
    if (trimmed.length < 1 || trimmed.length > BAN_REASON_MAX_LENGTH) {
      throw new Error(`ban reason must have 1 to ${BAN_REASON_MAX_LENGTH} characters`);
    }
    return trimmed;
  }

  /**
   * Records the CPF of an already banned driver in `banned_cpfs` (part 22): used when a payout that
   * was in flight at the ban is paid, since the ban only records a CPF that received money.
   */
  async banCpfIfBanned(executor: DbExecutor, userId: string): Promise<void> {
    const [row] = await executor
      .select({ cpf: driverPayoutProfiles.cpf })
      .from(driverPayoutProfiles)
      .innerJoin(users, eq(users.id, driverPayoutProfiles.driverId))
      .where(and(eq(driverPayoutProfiles.driverId, userId), isNotNull(users.bannedAt)));
    if (!row) return;
    await executor
      .insert(bannedCpfs)
      .values({ cpfHash: this.hashCpf(row.cpf), sourceUserId: userId })
      .onConflictDoNothing({ target: bannedCpfs.cpfHash });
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
