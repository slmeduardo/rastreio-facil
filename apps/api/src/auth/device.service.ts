import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { RULES } from "@rastreio/shared";
import { and, desc, eq, gte, lt, sql } from "drizzle-orm";
import { PeriodicTask } from "../common/periodic-task.js";
import { describeError } from "../common/safe-exception.filter.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { bannedInstallations, userDevices } from "../db/schema.js";
import type { DeviceInfo } from "./device-info.js";

const DEVICE_PURGE_EVERY_MS = 24 * 60 * 60_000;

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
 * Device records (part 17): records the device of an account, bans the installations seen on a
 * banned account, checks banned installations and deletes devices not seen for 90 days. All
 * deadlines use the database clock. Never logs an installation id.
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
   * Signup and login: one upsert, updating `last_seen_at` and every valid field (absent/invalid
   * headers never overwrite a stored value). One row per account and installation id.
   */
  async record(
    userId: string,
    device: DeviceInfo | null,
    executor: DbExecutor = this.database.db,
  ): Promise<void> {
    if (device === null) return;
    await executor
      .insert(userDevices)
      .values({
        userId,
        installationId: device.installationId,
        platform: device.platform,
        appVersion: device.appVersion,
        osVersion: device.osVersion,
      })
      .onConflictDoUpdate({
        target: [userDevices.userId, userDevices.installationId],
        set: {
          platform: sql`coalesce(excluded.platform, ${userDevices.platform})`,
          appVersion: sql`coalesce(excluded.app_version, ${userDevices.appVersion})`,
          osVersion: sql`coalesce(excluded.os_version, ${userDevices.osVersion})`,
          lastSeenAt: sql`now()`,
        },
      });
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
   * Authenticated request: one upsert that is a no-op while the last write is less than an hour old.
   * Never fails the request; a failure is logged with `describeError` only.
   */
  async recordOnRequest(userId: string, device: DeviceInfo | null): Promise<void> {
    if (device === null) return;
    try {
      await this.database.db
        .insert(userDevices)
        .values({
          userId,
          installationId: device.installationId,
          platform: device.platform,
          appVersion: device.appVersion,
          osVersion: device.osVersion,
        })
        .onConflictDoUpdate({
          target: [userDevices.userId, userDevices.installationId],
          set: {
            platform: sql`coalesce(excluded.platform, ${userDevices.platform})`,
            appVersion: sql`coalesce(excluded.app_version, ${userDevices.appVersion})`,
            osVersion: sql`coalesce(excluded.os_version, ${userDevices.osVersion})`,
            lastSeenAt: sql`now()`,
          },
          setWhere: sql`${userDevices.lastSeenAt} < now() - interval '1 hour'`,
        });
    } catch (error: unknown) {
      this.logger.error(describeError(error));
    }
  }

  /** True when the installation id is in `banned_installations`; the executor may be a transaction. */
  async isInstallationBanned(executor: DbExecutor, installationId: string): Promise<boolean> {
    const [row] = await executor
      .select({ id: bannedInstallations.id })
      .from(bannedInstallations)
      .where(eq(bannedInstallations.installationId, installationId))
      .limit(1);
    return row !== undefined;
  }

  /**
   * Copies the installations seen on the account in the last 90 days into `banned_installations`
   * (same transaction of the ban). Repeating an installation is a no-op.
   */
  async banForUser(executor: DbExecutor, userId: string): Promise<void> {
    const rows = await executor
      .select({ installationId: userDevices.installationId })
      .from(userDevices)
      .where(
        and(
          eq(userDevices.userId, userId),
          gte(
            userDevices.lastSeenAt,
            sql`now() - make_interval(days => ${RULES.DEVICE_RETENTION_DAYS})`,
          ),
        ),
      );
    if (rows.length === 0) return;
    await executor
      .insert(bannedInstallations)
      .values(rows.map((row) => ({ installationId: row.installationId, sourceUserId: userId })))
      .onConflictDoNothing({ target: bannedInstallations.installationId });
  }

  /** Devices of one account with whether each is banned, most recently seen first. */
  async listForUser(userId: string): Promise<UserDeviceRow[]> {
    return this.database.db
      .select({
        installationId: userDevices.installationId,
        platform: userDevices.platform,
        appVersion: userDevices.appVersion,
        osVersion: userDevices.osVersion,
        firstSeenAt: userDevices.firstSeenAt,
        lastSeenAt: userDevices.lastSeenAt,
        banned: sql<boolean>`${bannedInstallations.id} is not null`,
      })
      .from(userDevices)
      .leftJoin(
        bannedInstallations,
        eq(bannedInstallations.installationId, userDevices.installationId),
      )
      .where(eq(userDevices.userId, userId))
      .orderBy(desc(userDevices.lastSeenAt), desc(userDevices.id));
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
