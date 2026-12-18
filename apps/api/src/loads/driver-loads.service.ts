import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import type { ApiError, AuthUser, DriverActiveLoad, DriverLoad } from "@rastreio/shared";
import { and, desc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { ThrottleService } from "../auth/throttle.service.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { loadCodes, loads, users } from "../db/schema.js";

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
  ) {}

  /** The active load or, without one, how the last tracked load ended. */
  async current(driverId: string): Promise<DriverActiveLoad> {
    const load = await this.active(driverId);
    if (load) return { load };
    const [last] = await this.database.db
      .select()
      .from(loads)
      .where(
        and(
          eq(loads.driverId, driverId),
          eq(loads.status, "closed"),
          isNotNull(loads.trackingStartedAt),
        ),
      )
      .orderBy(desc(loads.closedAt))
      .limit(1);
    const outcome = last?.outcome;
    if (!last || !outcome || outcome === "cancelled" || outcome === "code_expired") {
      return { load: null };
    }
    return {
      load: null,
      lastResult: {
        loadId: last.id,
        outcome,
        rewardCents: outcome === "completed" ? last.driverRewardCents : 0,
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
    const load: DriverLoad = {
      id: row.id,
      status: row.status,
      name: row.name,
      pickup: { address: row.pickupAddress, lat: row.pickupLat, lng: row.pickupLng },
      dropoff: { address: row.dropoffAddress, lat: row.dropoffLat, lng: row.dropoffLng },
      rewardCents: row.driverRewardCents,
      ...(row.shipperClosedAt && { shipperClosedAt: row.shipperClosedAt.toISOString() }),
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
}
