import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { RULES } from "@rastreio/shared";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { PeriodicTask } from "../common/periodic-task.js";
import { describeError } from "../common/safe-exception.filter.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { installationBanLifts, userDevices } from "../db/schema.js";
import type { DeviceInfo } from "./device-info.js";

const DEVICE_PURGE_EVERY_MS = 24 * 60 * 60_000;
/** Most recently seen devices shown in the account panel (the export stays complete). */
const ADMIN_DEVICE_LIST_LIMIT = 20;

export type UserDeviceRow = {
  installationId: string;
  platform: "ios" | "android" | "web" | null;
  appVersion: string | null;
  osVersion: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  banned: boolean;
};

/**
 * Device records (part 17): records the device of an account (at most
 * `RULES.DEVICE_MAX_PER_ACCOUNT` installations seen in the last 90 days per account; a new id past
 * the cap is ignored and old rows are never evicted), bans the installations seen on a banned
 * account, checks banned installations and deletes devices not seen for 90 days. All deadlines use
 * the database clock. Never logs an installation id.
 */
@Injectable()
export class DeviceService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(DeviceService.name);
  private readonly daily = new PeriodicTask(
    () => this.purgeExpired(),
    DEVICE_PURGE_EVERY_MS,
    this.logger,
  );

  constructor(private readonly database: DatabaseService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.daily.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.daily.stop();
  }

  /**
   * Signup and login: one INSERT ... SELECT ... ON CONFLICT statement, updating `last_seen_at` and
   * every valid field (absent/invalid headers never overwrite a stored value). One row per account
   * and installation id; an installation beyond the 10-per-90-days cap is ignored unless it already
   * has a row (the count excludes the installation itself).
   */
  async record(
    userId: string,
    device: DeviceInfo | null,
    executor: DbExecutor = this.database.db,
  ): Promise<void> {
    if (device === null) return;
    await executor.execute(sql`
      INSERT INTO user_devices (
        user_id, installation_id, platform, app_version, os_version, first_seen_at, last_seen_at
      )
      SELECT
        ${userId}::uuid, ${device.installationId}::uuid,
        ${device.platform}::text, ${device.appVersion}::text, ${device.osVersion}::text,
        now(), now()
      WHERE (
        SELECT count(*) FROM user_devices
        WHERE user_id = ${userId}::uuid
          AND installation_id <> ${device.installationId}::uuid
          AND last_seen_at >= now() - make_interval(days => ${RULES.DEVICE_RETENTION_DAYS})
      ) < ${RULES.DEVICE_MAX_PER_ACCOUNT}
      ON CONFLICT (user_id, installation_id) DO UPDATE SET
        platform = coalesce(excluded.platform, user_devices.platform),
        app_version = coalesce(excluded.app_version, user_devices.app_version),
        os_version = coalesce(excluded.os_version, user_devices.os_version),
        last_seen_at = now()
    `);
  }

  /** Signup/login write: a failure is only logged, never fails the account flow. */
  async recordBestEffort(userId: string, device: DeviceInfo | null): Promise<void> {
    if (device === null) return;
    try {
      await this.record(userId, device);
    } catch (error: unknown) {
      this.logger.error(describeError(error));
    }
  }

  /**
   * Authenticated request: first a plain UPDATE, which only touches rows not seen for an hour (no
   * BEFORE INSERT trigger and no ON CONFLICT lock while the row is recent); only when it updated
   * nothing does a single INSERT ... SELECT ... WHERE NOT EXISTS try to create a missing row,
   * still under the 10-device cap. Never fails the request; a failure is logged with `describeError`.
   */
  async recordOnRequest(userId: string, device: DeviceInfo | null): Promise<void> {
    if (device === null) return;
    try {
      const updated = await this.database.db.execute<{ id: string }>(sql`
        UPDATE user_devices
        SET last_seen_at = now(),
            platform = coalesce(${device.platform}::text, platform),
            app_version = coalesce(${device.appVersion}::text, app_version),
            os_version = coalesce(${device.osVersion}::text, os_version)
        WHERE user_id = ${userId}::uuid
          AND installation_id = ${device.installationId}::uuid
          AND last_seen_at < now() - interval '1 hour'
        RETURNING id
      `);
      if (updated.length > 0) return;
      await this.database.db.execute(sql`
        INSERT INTO user_devices (
          user_id, installation_id, platform, app_version, os_version, first_seen_at, last_seen_at
        )
        SELECT
          ${userId}::uuid, ${device.installationId}::uuid,
          ${device.platform}::text, ${device.appVersion}::text, ${device.osVersion}::text,
          now(), now()
        WHERE NOT EXISTS (
          SELECT 1 FROM user_devices
          WHERE user_id = ${userId}::uuid AND installation_id = ${device.installationId}::uuid
        )
        AND (
          SELECT count(*) FROM user_devices
          WHERE user_id = ${userId}::uuid
            AND last_seen_at >= now() - make_interval(days => ${RULES.DEVICE_RETENTION_DAYS})
        ) < ${RULES.DEVICE_MAX_PER_ACCOUNT}
        ON CONFLICT (user_id, installation_id) DO NOTHING
      `);
    } catch (error: unknown) {
      this.logger.error(describeError(error));
    }
  }

  /**
   * True when the installation has a ban newer than its latest lift (or no lift); the executor may
   * be a transaction. A lift never erases the ban row: the comparison is what makes it inactive.
   */
  async isInstallationBanned(executor: DbExecutor, installationId: string): Promise<boolean> {
    const [row] = await executor.execute<{ banned: boolean }>(sql`
      SELECT EXISTS (
        SELECT 1 FROM banned_installations b
        WHERE b.installation_id = ${installationId}::uuid
          AND b.created_at > COALESCE(
            (
              SELECT MAX(l.created_at) FROM installation_ban_lifts l
              WHERE l.installation_id = ${installationId}::uuid
            ),
            '-infinity'::timestamptz
          )
      ) AS banned
    `);
    return row?.banned === true;
  }

  /**
   * Copies the installations seen on the account in the last 90 days into `banned_installations`
   * in one INSERT ... SELECT (same transaction of the ban). A new row is added even when an older
   * ban exists, so a later account ban re-bans a device after a lift. No per-row parameters.
   */
  async banForUser(executor: DbExecutor, userId: string): Promise<void> {
    await executor.execute(sql`
      INSERT INTO banned_installations (installation_id, source_user_id)
      SELECT installation_id, ${userId}::uuid
      FROM user_devices
      WHERE user_id = ${userId}::uuid
        AND last_seen_at >= now() - make_interval(days => ${RULES.DEVICE_RETENTION_DAYS})
      ON CONFLICT DO NOTHING
    `);
  }

  /**
   * Devices of one account with whether each is actively banned, most recently seen first, limited
   * to the 20 most recent for the panel. The account export reads `user_devices` directly (capped
   * by the 10-per-90-days rule).
   */
  async listForUser(userId: string): Promise<UserDeviceRow[]> {
    return this.database.db
      .select({
        installationId: userDevices.installationId,
        platform: userDevices.platform,
        appVersion: userDevices.appVersion,
        osVersion: userDevices.osVersion,
        firstSeenAt: userDevices.firstSeenAt,
        lastSeenAt: userDevices.lastSeenAt,
        banned: sql<boolean>`EXISTS (
          SELECT 1 FROM banned_installations b
          WHERE b.installation_id = "user_devices"."installation_id"
            AND b.created_at > COALESCE(
              (
                SELECT MAX(l.created_at) FROM installation_ban_lifts l
                WHERE l.installation_id = "user_devices"."installation_id"
              ),
              '-infinity'::timestamptz
            )
        )`,
      })
      .from(userDevices)
      .where(eq(userDevices.userId, userId))
      .orderBy(desc(userDevices.lastSeenAt), desc(userDevices.id))
      .limit(ADMIN_DEVICE_LIST_LIMIT);
  }

  /**
   * Resolves the 8-character short id shown in the panel to the account's installation id; returns
   * null when the account has no device or more than one matching prefix (the caller answers 404).
   */
  async findInstallationIdByShort(
    executor: DbExecutor,
    userId: string,
    shortId: string,
  ): Promise<string | null> {
    const rows = await executor
      .select({ installationId: userDevices.installationId })
      .from(userDevices)
      .where(
        and(
          eq(userDevices.userId, userId),
          sql`${userDevices.installationId}::text LIKE ${`${shortId}%`}`,
        ),
      )
      .limit(2);
    if (rows.length !== 1) return null;
    return rows[0]?.installationId ?? null;
  }

  /** Records a device ban lift (append-only); the caller records the audit in the same transaction. */
  async liftInstallationBan(
    executor: DbExecutor,
    installationId: string,
    liftedBy: string,
    reason: string,
  ): Promise<Date> {
    const [row] = await executor
      .insert(installationBanLifts)
      .values({ installationId, liftedBy, reason })
      .returning({ createdAt: installationBanLifts.createdAt });
    if (!row) throw new Error("lift returned no row");
    return row.createdAt;
  }

  /** Daily retention: deletes devices not seen for 90 days (the same deadline as GPS points). */
  async purgeExpired(): Promise<void> {
    const deleted = await this.database.db
      .delete(userDevices)
      .where(
        lt(
          userDevices.lastSeenAt,
          sql`now() - make_interval(days => ${RULES.DEVICE_RETENTION_DAYS})`,
        ),
      )
      .returning({ id: userDevices.id });
    if (deleted.length > 0) this.logger.log(`devices deleted: ${deleted.length}`);
  }
}
