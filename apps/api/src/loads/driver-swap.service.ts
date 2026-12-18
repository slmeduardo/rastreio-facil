import {
  type BeforeApplicationShutdown,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  UnauthorizedException,
} from "@nestjs/common";
import { type ApiError, RULES } from "@rastreio/shared";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { BATCH_SIZE, drainInBatches } from "../common/drain-in-batches.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { loadCodes, loads, users } from "../db/schema.js";
import { PixRecordsService } from "../payments/pix-records.service.js";
import { issueLoadCode } from "./load-state.js";

const IDLE_EVERY_MS = 60 * 60_000;

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

function notAllowed(): ConflictException {
  const body: ApiError = { code: "swap_not_allowed" };
  return new ConflictException(body);
}

/**
 * Takes the driver out of a load before tracking (rule 5.6). The load goes back to `paid`; only the
 * first time gets a new code. No money moves.
 */
@Injectable()
export class DriverSwapService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(DriverSwapService.name);
  private readonly idle = new PeriodicTask(() => this.releaseIdle(), IDLE_EVERY_MS, this.logger);

  constructor(
    private readonly database: DatabaseService,
    private readonly records: PixRecordsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.idle.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.idle.stop();
  }

  /** `404` for another account's load. Repeating it changes nothing. */
  async byShipper(shipperId: string, loadId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await this.lockUser(tx, shipperId);
      const load = await this.lock(tx, and(eq(loads.id, loadId), eq(loads.shipperId, shipperId)));
      if (!load) throw notFound();
      if (load.status === "paid" && load.driverSwaps > 0) return;
      if (load.status !== "linked" || load.driverSwaps > 0) throw notAllowed();
      if (await this.records.wasReturned(tx, loadId)) throw notAllowed();
      await this.release(tx, load, "shipper");
    });
  }

  /** The driver gives up: allowed every time, as the load cannot keep a driver who left. */
  async byDriver(driverId: string, loadId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await this.lockUser(tx, driverId);
      const load = await this.lock(tx, and(eq(loads.id, loadId), eq(loads.driverId, driverId)));
      if (load?.status === "tracking") throw notAllowed();
      if (load?.status !== "linked") throw notFound();
      await this.release(tx, load, "driver");
    });
  }

  /** Linked for too long without tracking: counts as the swap (rule 5.6). */
  async releaseIdle(): Promise<void> {
    const idle = and(
      eq(loads.status, "linked"),
      eq(loadCodes.status, "used"),
      eq(loadCodes.usedBy, loads.driverId),
      lte(loadCodes.usedAt, sql`now() - make_interval(days => ${RULES.LINKED_MAX_DAYS})`),
    );
    await drainInBatches(
      () =>
        this.database.db
          .select({ id: loads.id, driverId: loads.driverId })
          .from(loads)
          .innerJoin(loadCodes, eq(loadCodes.loadId, loads.id))
          .where(idle)
          .limit(BATCH_SIZE),
      async ({ id, driverId }) => {
        if (!driverId) return;
        await this.database.db.transaction(async (tx) => {
          const load = await this.lock(tx, and(eq(loads.id, id), eq(loads.driverId, driverId)));
          if (load?.status === "linked") await this.release(tx, load, "idle");
        });
      },
      this.logger,
    );
  }

  private async release(
    tx: DbExecutor,
    load: { id: string; driverSwaps: number; driverId: string | null },
    revokedBy: "shipper" | "driver" | "idle",
  ): Promise<void> {
    if (!load.driverId) throw new Error("linked load without driver");
    await tx
      .update(loadCodes)
      .set({ status: "revoked", revokedAt: sql`now()`, revokedBy })
      .where(
        and(
          eq(loadCodes.loadId, load.id),
          eq(loadCodes.status, "used"),
          eq(loadCodes.usedBy, load.driverId),
        ),
      );
    await tx
      .update(loads)
      .set({ status: "paid", driverId: null, driverSwaps: 1 })
      .where(eq(loads.id, load.id));
    if (load.driverSwaps === 0 && !(await this.records.wasReturned(tx, load.id))) {
      await issueLoadCode(tx, load.id);
    }
  }

  private async lockUser(tx: DbExecutor, userId: string): Promise<void> {
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .for("no key update");
    if (!user) {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
  }

  private async lock(tx: DbExecutor, where: ReturnType<typeof and>) {
    const [load] = await tx
      .select({
        id: loads.id,
        status: loads.status,
        driverSwaps: loads.driverSwaps,
        driverId: loads.driverId,
      })
      .from(loads)
      .where(where)
      .for("update");
    return load;
  }
}
