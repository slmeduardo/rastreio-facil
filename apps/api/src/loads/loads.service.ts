import { Injectable, NotFoundException } from "@nestjs/common";
import type { ApiError, Load, LoadLive, LoadReceipt } from "@rastreio/shared";
import { and, asc, desc, eq, gt, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service.js";
import { deliveryReceipts, loadCodes, loads, pixCharges } from "../db/schema.js";
import { liveNumbers } from "./live-numbers.js";
import { loadTimeline, type TimelineCode } from "./load-timeline.js";
import { ReceiptStorage } from "./receipt-storage.js";
import { readNewestTrackingPoints, type TrackingPointReading } from "./tracking.service.js";

const LIST_LIMIT = 100;

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

/** Reads of a shipper's own loads. */
@Injectable()
export class LoadsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly storage: ReceiptStorage,
  ) {}

  /** Newest first. */
  list(shipperId: string): Promise<Load[]> {
    return this.find(shipperId);
  }

  /** `404` for a load of another account, the same as one that does not exist. */
  async get(shipperId: string, loadId: string): Promise<Load> {
    const [load] = await this.find(shipperId, eq(loads.id, loadId));
    if (!load) throw notFound();
    return load;
  }

  /** The receipt photo, only to the shipper of the closed load; `404` otherwise (rule 13). */
  async receipt(shipperId: string, loadId: string): Promise<LoadReceipt> {
    const [row] = await this.database.db
      .select({ takenAt: deliveryReceipts.takenAt, key: deliveryReceipts.storageKey })
      .from(deliveryReceipts)
      .innerJoin(loads, eq(loads.id, deliveryReceipts.loadId))
      .where(and(eq(loads.id, loadId), eq(loads.shipperId, shipperId), eq(loads.status, "closed")));
    const photo = row ? await this.storage.get(row.key) : null;
    if (!row || !photo) throw notFound();
    return { takenAt: row.takenAt.toISOString(), photoBase64: photo.toString("base64") };
  }

  /**
   * A load with a `failed` charge is left out: it is what remains of a creation answered with `503`,
   * whose Pix the shipper never saw.
   */
  private async find(shipperId: string, filter?: SQL): Promise<Load[]> {
    const rows = await this.database.db
      .select({
        load: loads,
        charge: pixCharges,
        code: loadCodes.code,
        receiptTakenAt: deliveryReceipts.takenAt,
        now: sql<number>`(extract(epoch from now()) * 1000)::float8`,
      })
      .from(loads)
      .leftJoin(pixCharges, eq(pixCharges.loadId, loads.id))
      .leftJoin(deliveryReceipts, eq(deliveryReceipts.loadId, loads.id))
      .leftJoin(
        loadCodes,
        and(
          eq(loadCodes.loadId, loads.id),
          eq(loadCodes.status, "active"),
          gt(loadCodes.expiresAt, sql`now()`),
        ),
      )
      .where(
        and(
          eq(loads.shipperId, shipperId),
          or(isNull(pixCharges.id), ne(pixCharges.status, "failed")),
          filter,
        ),
      )
      .orderBy(desc(loads.createdAt), desc(loads.id))
      .limit(LIST_LIMIT);
    if (rows.length === 0) return [];
    const codesByLoad = await this.codesByLoad(rows.map(({ load }) => load.id));
    const trackingIds = [
      ...new Set(
        rows
          .filter(
            ({ load }) =>
              load.status === "tracking" && !load.shipperClosedAt && load.trackingStartedAt,
          )
          .map(({ load }) => load.id),
      ),
    ];
    const pointsByLoad: Map<string, TrackingPointReading[]> =
      trackingIds.length > 0
        ? await readNewestTrackingPoints(this.database.db, trackingIds)
        : new Map();
    const result: Load[] = [];
    for (const { load, charge, code, receiptTakenAt, now } of rows) {
      const live = this.liveOf(load, now, pointsByLoad.get(load.id) ?? []);
      result.push({
        id: load.id,
        status: load.status,
        outcome: load.outcome,
        name: load.name,
        priceCents: load.priceCents,
        creditAppliedCents: load.creditAppliedCents,
        pickup: { address: load.pickupAddress, lat: load.pickupLat, lng: load.pickupLng },
        dropoff: { address: load.dropoffAddress, lat: load.dropoffLat, lng: load.dropoffLng },
        createdAt: load.createdAt.toISOString(),
        paidAt: load.paidAt?.toISOString() ?? null,
        ...(load.shipperClosedAt && { shipperClosedAt: load.shipperClosedAt.toISOString() }),
        ...(load.status === "closed" &&
          receiptTakenAt && { receiptTakenAt: receiptTakenAt.toISOString() }),
        ...(load.status === "closed" &&
          load.coveragePercent !== null && { coveragePercent: load.coveragePercent }),
        code: load.status === "paid" ? code : null,
        ...(load.status === "linked" && load.driverSwaps === 0 && { canReleaseDriver: true }),
        pix:
          charge === null || charge.status === "failed"
            ? null
            : {
                status: charge.status,
                baseCents: charge.baseCents,
                feeCents: charge.feeCents,
                totalCents: charge.totalCents,
                copyPasteCode: charge.copyPasteCode,
                expiresAt: charge.expiresAt.toISOString(),
              },
        timeline: loadTimeline({
          load: {
            createdAt: load.createdAt,
            paidAt: load.paidAt,
            trackingStartedAt: load.trackingStartedAt,
            shipperClosedAt: load.shipperClosedAt,
            closedAt: load.closedAt,
          },
          codes: codesByLoad.get(load.id) ?? [],
          receiptTakenAt,
        }),
        live,
      });
    }
    return result;
  }

  /** Every code of the listed loads in a single query, in creation order. */
  private async codesByLoad(loadIds: string[]): Promise<Map<string, TimelineCode[]>> {
    const rows = await this.database.db
      .select({
        loadId: loadCodes.loadId,
        createdAt: loadCodes.createdAt,
        usedAt: loadCodes.usedAt,
        revokedAt: loadCodes.revokedAt,
      })
      .from(loadCodes)
      .where(inArray(loadCodes.loadId, loadIds))
      .orderBy(asc(loadCodes.createdAt), asc(loadCodes.id));
    const byLoad = new Map<string, TimelineCode[]>();
    for (const row of rows) {
      const codes = byLoad.get(row.loadId) ?? [];
      codes.push({ createdAt: row.createdAt, usedAt: row.usedAt, revokedAt: row.revokedAt });
      byLoad.set(row.loadId, codes);
    }
    return byLoad;
  }

  /** Only in tracking without `shipperClosedAt`, with the same points and limit as the view. */
  private liveOf(
    load: typeof loads.$inferSelect,
    now: number,
    points: readonly TrackingPointReading[],
  ): LoadLive | null {
    if (load.status !== "tracking" || load.shipperClosedAt || !load.trackingStartedAt) return null;
    return liveNumbers({
      startedAt: load.trackingStartedAt.getTime(),
      now,
      points: points.map((point) => ({
        at: point.recordedAt.getTime(),
        lat: point.lat,
        lng: point.lng,
      })),
      dropoff: { lat: load.dropoffLat, lng: load.dropoffLng },
    });
  }
}
