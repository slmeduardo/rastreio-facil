import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { distanceMeters, RULES } from "@rastreio/shared";
import { and, eq, exists, lt, sql } from "drizzle-orm";
import { BATCH_SIZE, drainInBatches } from "../common/drain-in-batches.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService } from "../db/database.service.js";
import { loads, routeSummaries, trackingPoints } from "../db/schema.js";

const PURGE_EVERY_MS = 60 * 60_000;
/** [A CONFIRMAR] What stays of a route: this many positions, with 2 decimal places (about 1 km). */
const SUMMARY_MAX_POSITIONS = 50;

const coarse = (degrees: number) => Math.round(degrees * 100) / 100;

/**
 * Replaces the raw points of a load by a summary of its route, 90 days after it ended, so that no
 * point leaves earlier (section 6.3). Never log a position.
 */
@Injectable()
export class RouteSummaryService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RouteSummaryService.name);
  private readonly purge = new PeriodicTask(
    () => this.purgeOldPoints(),
    PURGE_EVERY_MS,
    this.logger,
  );

  constructor(private readonly database: DatabaseService) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.purge.start();
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.purge.stop();
  }

  async purgeOldPoints(): Promise<void> {
    const old = and(
      eq(loads.status, "closed"),
      lt(loads.closedAt, sql`now() - make_interval(days => ${RULES.POINTS_RETENTION_DAYS})`),
    );
    const hasPoints = exists(
      this.database.db
        .select({ one: sql`1` })
        .from(trackingPoints)
        .where(eq(trackingPoints.loadId, loads.id)),
    );
    await drainInBatches(
      () =>
        this.database.db
          .select({ id: loads.id })
          .from(loads)
          .where(and(old, hasPoints))
          .limit(BATCH_SIZE),
      ({ id }) => this.summarize(id),
      this.logger,
    );
  }

  /** The summary and the deletion happen together, once. */
  private async summarize(loadId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      // Makes two instances take turns: the second one finds no points.
      await tx.select({ id: loads.id }).from(loads).where(eq(loads.id, loadId)).for("update");
      const points = await tx
        .select()
        .from(trackingPoints)
        .where(eq(trackingPoints.loadId, loadId))
        .orderBy(trackingPoints.recordedAt);
      const first = points[0];
      const last = points.at(-1);
      if (!first || !last) return;
      let meters = 0;
      for (const [index, point] of points.entries()) {
        meters += distanceMeters(points[index - 1] ?? point, point);
      }
      const step = Math.max(1, (points.length - 1) / (SUMMARY_MAX_POSITIONS - 1));
      const path: [number, number][] = [];
      for (let i = 0; i < Math.min(points.length, SUMMARY_MAX_POSITIONS); i++) {
        const { lat, lng } = points[Math.round(i * step)] ?? last;
        path.push([coarse(lat), coarse(lng)]);
      }
      await tx.insert(routeSummaries).values({
        loadId,
        pointCount: points.length,
        mockedCount: points.filter((point) => point.isMocked).length,
        firstRecordedAt: first.recordedAt,
        lastRecordedAt: last.recordedAt,
        distanceMeters: Math.round(meters),
        path,
      });
      await tx.delete(trackingPoints).where(eq(trackingPoints.loadId, loadId));
    });
  }
}
