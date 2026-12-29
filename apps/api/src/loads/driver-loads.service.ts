import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import {
  type ApiError,
  type AuthUser,
  type DriverActiveLoad,
  type DriverLoad,
  type DriverLoadPreview,
  type DriverLoadResult,
  distanceMeters,
  type LoadPlace,
} from "@rastreio/shared";
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { ThrottleService } from "../auth/throttle.service.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import {
  driverWalletEntries,
  loadAddressEdits,
  loadCodes,
  loadOutcomeCorrections,
  loads,
  users,
} from "../db/schema.js";
import { PixRecordsService } from "../payments/pix-records.service.js";
import { trackingEndsAt } from "./tracking-limits.js";

type LinkResult =
  | { kind: "linked"; load: DriverLoad }
  | { kind: "invalid_code" }
  | { kind: "busy" }
  | { kind: "gone" };

/** The driver side of a load (rules 5.2 and 5.3). Linking moves no money. */
@Injectable()
export class DriverLoadsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly throttle: ThrottleService,
    private readonly records: PixRecordsService,
  ) {}

  /** The active load or, without one, how the last tracked load ended. */
  async current(driverId: string): Promise<DriverActiveLoad> {
    const load = await this.active(driverId);
    if (load) return { load };
    const { db } = this.database;
    const [last] = await db
      .select()
      .from(loads)
      .where(
        and(
          eq(loads.driverId, driverId),
          eq(loads.status, "closed"),
          or(
            and(
              isNotNull(loads.trackingStartedAt),
              inArray(loads.outcome, ["completed", "low_coverage", "unproven_delivery"]),
            ),
            and(isNull(loads.trackingStartedAt), eq(loads.outcome, "cancelled")),
          ),
        ),
      )
      .orderBy(desc(loads.closedAt), desc(loads.id))
      .limit(1);
    const [released] = await db
      .select({
        loadId: loadCodes.loadId,
        endedAt: loadCodes.revokedAt,
        dropoffAddress: loads.dropoffAddress,
      })
      .from(loadCodes)
      .innerJoin(loads, eq(loads.id, loadCodes.loadId))
      .where(
        and(
          eq(loadCodes.usedBy, driverId),
          eq(loadCodes.status, "revoked"),
          inArray(loadCodes.revokedBy, ["shipper", "idle"]),
        ),
      )
      .orderBy(desc(loadCodes.revokedAt), desc(loadCodes.id))
      .limit(1);
    const fromLoad = last ? await this.resultFromLoad(last) : null;
    let fromRelease: { endedAt: Date; result: DriverLoadResult } | null = null;
    if (released?.endedAt) {
      // The address as it was on release (part 22): a later dropoff correction's `fromAddress`
      // is the address right before that correction, i.e. the one the released driver saw.
      let dropoffAddress = released.dropoffAddress;
      const [correction] = await db
        .select({ fromAddress: loadAddressEdits.fromAddress })
        .from(loadAddressEdits)
        .where(
          and(
            eq(loadAddressEdits.loadId, released.loadId),
            eq(loadAddressEdits.field, "dropoff"),
            gt(loadAddressEdits.createdAt, released.endedAt),
          ),
        )
        .orderBy(asc(loadAddressEdits.createdAt), asc(loadAddressEdits.id))
        .limit(1);
      if (correction) dropoffAddress = correction.fromAddress;
      fromRelease = {
        endedAt: released.endedAt,
        result: {
          loadId: released.loadId,
          outcome: "released",
          endedAt: released.endedAt.toISOString(),
          rewardCents: 0,
          dropoffAddress,
        },
      };
    }
    const chosen =
      fromLoad && fromRelease
        ? fromLoad.endedAt.getTime() >= fromRelease.endedAt.getTime()
          ? fromLoad
          : fromRelease
        : (fromLoad ?? fromRelease);
    if (!chosen) return { load: null };
    return { load: null, lastResult: chosen.result };
  }

  private async resultFromLoad(
    last: typeof loads.$inferSelect,
  ): Promise<{ endedAt: Date; result: DriverLoadResult } | null> {
    if (!last.closedAt || !last.outcome || last.outcome === "code_expired") return null;
    if (last.outcome === "unproven_delivery") {
      const [correction] = await this.database.db
        .select({
          amountCents: driverWalletEntries.amountCents,
          availableAt: sql<
            Date | string
          >`wallet_entry_available_at(${driverWalletEntries.loadId}, ${driverWalletEntries.availableAt})`,
        })
        .from(loadOutcomeCorrections)
        .innerJoin(
          driverWalletEntries,
          and(
            eq(driverWalletEntries.loadId, loadOutcomeCorrections.loadId),
            eq(driverWalletEntries.kind, "reward_correction"),
          ),
        )
        .where(eq(loadOutcomeCorrections.loadId, last.id))
        .limit(1);
      if (correction) {
        return {
          endedAt: last.closedAt,
          result: {
            loadId: last.id,
            outcome: "unproven_delivery",
            endedAt: last.closedAt.toISOString(),
            availableAt: (correction.availableAt instanceof Date
              ? correction.availableAt
              : new Date(correction.availableAt)
            ).toISOString(),
            correctedBySupport: true,
            rewardCents: correction.amountCents,
            dropoffAddress: last.dropoffAddress,
          },
        };
      }
    }
    const outcome =
      last.outcome === "unproven_delivery" && last.interruptedAt !== null
        ? "interrupted"
        : last.outcome;
    const completed = outcome === "completed";
    let availableAt: string | undefined;
    if (completed) {
      const [reward] = await this.database.db
        .select({
          availableAt: sql<
            Date | string
          >`wallet_entry_available_at(${driverWalletEntries.loadId}, ${driverWalletEntries.availableAt})`,
        })
        .from(driverWalletEntries)
        .where(
          and(eq(driverWalletEntries.loadId, last.id), eq(driverWalletEntries.kind, "reward")),
        );
      availableAt =
        reward === undefined
          ? undefined
          : (reward.availableAt instanceof Date
              ? reward.availableAt
              : new Date(reward.availableAt)
            ).toISOString();
    }
    return {
      endedAt: last.closedAt,
      result: {
        loadId: last.id,
        outcome,
        endedAt: last.closedAt.toISOString(),
        ...(availableAt !== undefined && { availableAt }),
        ...(completed && last.closedBy !== null && { closedBy: last.closedBy }),
        rewardCents: completed ? last.driverRewardCents : 0,
        dropoffAddress: last.dropoffAddress,
      },
    };
  }

  /** The load linked to this driver, or null. */
  async active(driverId: string, executor: DbExecutor = this.database.db) {
    const [row] = await executor
      .select()
      .from(loads)
      .where(and(eq(loads.driverId, driverId), inArray(loads.status, ["linked", "tracking"])));
    if (!row) return null;
    if (row.status !== "linked" && row.status !== "tracking") throw new Error("unexpected status");
    const [code] = await executor
      .select({ usedAt: loadCodes.usedAt })
      .from(loadCodes)
      .where(
        and(
          eq(loadCodes.loadId, row.id),
          eq(loadCodes.usedBy, driverId),
          eq(loadCodes.status, "used"),
          isNotNull(loadCodes.usedAt),
        ),
      )
      .orderBy(desc(loadCodes.usedAt), desc(loadCodes.id))
      .limit(1);
    const linksAt = code?.usedAt ?? null;
    const edits = linksAt
      ? await executor
          .select()
          .from(loadAddressEdits)
          .where(and(eq(loadAddressEdits.loadId, row.id), gte(loadAddressEdits.createdAt, linksAt)))
          .orderBy(asc(loadAddressEdits.createdAt), asc(loadAddressEdits.id))
      : [];
    const load: DriverLoad = {
      id: row.id,
      status: row.status,
      name: row.name,
      pickup: { address: row.pickupAddress, lat: row.pickupLat, lng: row.pickupLng },
      dropoff: { address: row.dropoffAddress, lat: row.dropoffLat, lng: row.dropoffLng },
      rewardCents: row.driverRewardCents,
      addressChanges: edits.map((edit) => ({
        field: edit.field,
        from: { address: edit.fromAddress, lat: edit.fromLat, lng: edit.fromLng },
        to: { address: edit.toAddress, lat: edit.toLat, lng: edit.toLng },
        at: edit.createdAt.toISOString(),
      })),
      trackingEndsAt:
        row.status === "tracking" && row.trackingStartedAt
          ? trackingEndsAt(row.trackingStartedAt).toISOString()
          : null,
    };
    return load;
  }

  /**
   * Links the load of `code` to the driver; the first one wins. The attempt is taken before the
   * code is looked up, so a burst cannot pass the limit, and only a wrong code keeps it.
   */
  async link(driver: AuthUser, code: string, ip: string): Promise<DriverLoad> {
    const subject = { email: driver.email, ip };
    await this.throttle.hit("link_code_email", subject);
    const result = await this.database.db.transaction((tx) => this.consume(tx, driver.id, code));

    if (result.kind === "invalid_code") {
      const body: ApiError = { code: "invalid_code" };
      throw new NotFoundException(body);
    }
    await this.throttle.refund("link_code_email", subject);
    if (result.kind === "busy") {
      const body: ApiError = { code: "driver_has_active_load" };
      throw new ConflictException(body);
    }
    if (result.kind === "gone") {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
    return result.load;
  }

  /**
   * Shows the load of `code` without linking it or touching the load and its code, except that a
   * returned Pix revokes the active code. Same attempt limit as `link`: a wrong or returned code
   * keeps the attempt, a valid code or an active load gives it back.
   */
  async preview(driver: AuthUser, code: string, ip: string): Promise<DriverLoadPreview> {
    const subject = { email: driver.email, ip };
    await this.throttle.hit("link_code_email", subject);
    if (await this.active(driver.id)) {
      await this.throttle.refund("link_code_email", subject);
      const body: ApiError = { code: "driver_has_active_load" };
      throw new ConflictException(body);
    }
    const row = await this.database.db.transaction(async (tx) => {
      const [found] = await tx
        .select({
          loadId: loads.id,
          name: loads.name,
          pickupAddress: loads.pickupAddress,
          pickupLat: loads.pickupLat,
          pickupLng: loads.pickupLng,
          dropoffAddress: loads.dropoffAddress,
          dropoffLat: loads.dropoffLat,
          dropoffLng: loads.dropoffLng,
          driverRewardCents: loads.driverRewardCents,
        })
        .from(loadCodes)
        .innerJoin(loads, eq(loads.id, loadCodes.loadId))
        .where(
          and(
            eq(loadCodes.code, code),
            eq(loadCodes.status, "active"),
            gt(loadCodes.expiresAt, sql`now()`),
            eq(loads.status, "paid"),
          ),
        );
      if (!found) return null;
      if (await this.records.wasReturned(tx, found.loadId)) {
        await this.revokeActiveCode(tx, found.loadId);
        return null;
      }
      return found;
    });
    if (!row) {
      const body: ApiError = { code: "invalid_code" };
      throw new NotFoundException(body);
    }
    await this.throttle.refund("link_code_email", subject);
    const pickup: LoadPlace = {
      address: row.pickupAddress,
      lat: row.pickupLat,
      lng: row.pickupLng,
    };
    const dropoff: LoadPlace = {
      address: row.dropoffAddress,
      lat: row.dropoffLat,
      lng: row.dropoffLng,
    };
    return {
      pickup,
      dropoff,
      distanceMeters: Math.round(distanceMeters(pickup, dropoff)),
      rewardCents: row.driverRewardCents,
      name: row.name,
    };
  }

  /** Locks in the order of every flow: `users`, then the load, then its code. */
  private async consume(tx: DbExecutor, driverId: string, code: string): Promise<LinkResult> {
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, driverId), isNull(users.deletedAt)))
      .for("no key update");
    if (!user) return { kind: "gone" };

    const [found] = await tx
      .select({ id: loadCodes.id, loadId: loadCodes.loadId, usedBy: loadCodes.usedBy })
      .from(loadCodes)
      .where(eq(loadCodes.code, code));
    const current = await this.active(driverId, tx);
    if (current) {
      // The same code sent again (a lost answer) returns the same load.
      const repeated = found?.loadId === current.id && found.usedBy === driverId;
      return repeated ? { kind: "linked", load: current } : { kind: "busy" };
    }
    if (!found) return { kind: "invalid_code" };

    // Another driver or a cancellation in progress holds this lock; the status is read after it.
    const [load] = await tx
      .select({ status: loads.status })
      .from(loads)
      .where(eq(loads.id, found.loadId))
      .for("update");
    if (load?.status !== "paid") return { kind: "invalid_code" };
    if (await this.records.wasReturned(tx, found.loadId)) {
      await this.revokeActiveCode(tx, found.loadId);
      return { kind: "invalid_code" };
    }
    const used = await tx
      .update(loadCodes)
      .set({ status: "used", usedAt: sql`now()`, usedBy: driverId })
      .where(
        and(
          eq(loadCodes.id, found.id),
          eq(loadCodes.status, "active"),
          gt(loadCodes.expiresAt, sql`now()`),
        ),
      )
      .returning({ id: loadCodes.id });
    if (used.length === 0) return { kind: "invalid_code" };
    await tx.update(loads).set({ status: "linked", driverId }).where(eq(loads.id, found.loadId));
    const linked = await this.active(driverId, tx);
    if (!linked) throw new Error("linked load not found");
    return { kind: "linked", load: linked };
  }

  private async revokeActiveCode(tx: DbExecutor, loadId: string): Promise<void> {
    await tx
      .update(loadCodes)
      .set({ status: "revoked" })
      .where(and(eq(loadCodes.loadId, loadId), eq(loadCodes.status, "active")));
  }
}
