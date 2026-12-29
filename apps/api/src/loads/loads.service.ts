import { GoneException, Injectable, NotFoundException } from "@nestjs/common";
import type { AdminReceiptResponse, ApiError, Load, LoadLive, LoadReceipt } from "@rastreio/shared";
import { and, asc, desc, eq, gt, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service.js";
import {
  deliveryReceipts,
  loadAddressEdits,
  loadCodes,
  loadOutcomeCorrections,
  loads,
  pixCharges,
  users,
} from "../db/schema.js";
import { PixRecordsService } from "../payments/pix-records.service.js";
import { driverFirstName } from "./driver-first-name.js";
import {
  type LiveCoverageHoles,
  liveCoveragePercent,
  readLiveCoverageHoles,
} from "./live-coverage.js";
import { liveNumbers } from "./live-numbers.js";
import { loadTimeline, type TimelineAddressEdit, type TimelineCode } from "./load-timeline.js";
import { ReceiptStorage } from "./receipt-storage.js";
import { readNewestTrackingPoints, type TrackingPointReading } from "./tracking.service.js";
import { trackingEndsAt, unprovenResultBy } from "./tracking-limits.js";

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
    private readonly records: PixRecordsService,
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

  /**
   * The receipt photo, only to the shipper of the closed load; `410 receipt_expired` once the
   * retention deleted the photo, `404` otherwise (rule 13).
   */
  async receipt(shipperId: string, loadId: string): Promise<LoadReceipt> {
    const receipt = await this.readReceipt(
      and(eq(loads.id, loadId), eq(loads.shipperId, shipperId), eq(loads.status, "closed")),
    );
    return { takenAt: receipt.takenAt, photoBase64: receipt.photoBase64 };
  }

  /**
   * The receipt photo of a closed load for the support panel (part 12), including the exact
   * position (only behind the audited route with reason); same `404` and `410 receipt_expired` as
   * the shipper route.
   */
  async receiptForSupport(loadId: string): Promise<AdminReceiptResponse> {
    return this.readReceipt(and(eq(loads.id, loadId), eq(loads.status, "closed")));
  }

  private async readReceipt(filter: SQL | undefined): Promise<AdminReceiptResponse> {
    const [row] = await this.database.db
      .select({
        takenAt: deliveryReceipts.takenAt,
        lat: deliveryReceipts.lat,
        lng: deliveryReceipts.lng,
        key: deliveryReceipts.storageKey,
        photoDeletedAt: deliveryReceipts.photoDeletedAt,
      })
      .from(deliveryReceipts)
      .innerJoin(loads, eq(loads.id, deliveryReceipts.loadId))
      .where(filter);
    if (!row) throw notFound();
    if (row.photoDeletedAt) {
      const body: ApiError = { code: "receipt_expired" };
      throw new GoneException(body);
    }
    const photo = await this.storage.get(row.key);
    if (!photo) throw notFound();
    return {
      takenAt: row.takenAt.toISOString(),
      lat: row.lat,
      lng: row.lng,
      photoBase64: photo.toString("base64"),
    };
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
        driverName: users.name,
        driverDeletedAt: users.deletedAt,
        now: sql<number>`(extract(epoch from now()) * 1000)::float8`,
      })
      .from(loads)
      .leftJoin(pixCharges, eq(pixCharges.loadId, loads.id))
      .leftJoin(users, eq(users.id, loads.driverId))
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
    const loadIds = rows.map(({ load }) => load.id);
    const codesByLoad = await this.codesByLoad(loadIds);
    const addressEditsByLoad = await this.addressEditsByLoad(loadIds);
    const correctionsByLoad = await this.outcomeCorrectionsByLoad(loadIds);
    const returnedByLoad = await this.records.returnedByLoad(this.database.db, loadIds);
    const trackingIds = [
      ...new Set(
        rows
          .filter(({ load }) => load.status === "tracking" && load.trackingStartedAt)
          .map(({ load }) => load.id),
      ),
    ];
    const pointsByLoad: Map<string, TrackingPointReading[]> =
      trackingIds.length > 0
        ? await readNewestTrackingPoints(this.database.db, trackingIds)
        : new Map();
    const coverageWindows = rows.flatMap(({ load, now }) =>
      load.status === "tracking" && load.trackingStartedAt
        ? [
            {
              loadId: load.id,
              startedAt: load.trackingStartedAt.getTime(),
              now: Math.min(now, trackingEndsAt(load.trackingStartedAt).getTime()),
            },
          ]
        : [],
    );
    const holesByLoad = await readLiveCoverageHoles(this.database.db, coverageWindows);
    const result: Load[] = [];
    for (const { load, charge, code, receiptTakenAt, driverName, driverDeletedAt, now } of rows) {
      const live = this.liveOf(
        load,
        now,
        pointsByLoad.get(load.id) ?? [],
        holesByLoad.get(load.id),
      );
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
        ...(load.status === "closed" &&
          load.outcome === "completed" &&
          load.closedBy !== null && { closedBy: load.closedBy }),
        ...(load.status === "closed" &&
          receiptTakenAt && { receiptTakenAt: receiptTakenAt.toISOString() }),
        ...(load.status === "closed" &&
          load.coveragePercent !== null && { coveragePercent: load.coveragePercent }),
        code: load.status === "paid" ? code : null,
        ...(load.status === "linked" &&
          load.driverSwaps === 0 &&
          returnedByLoad.get(load.id) !== true && { canReleaseDriver: true }),
        ...((load.status === "paid" || load.status === "linked") && {
          addressEditsLeft: 2 - load.addressEdits,
        }),
        ...(load.status === "tracking" &&
          load.trackingStartedAt && {
            trackingEndsAt: trackingEndsAt(load.trackingStartedAt).toISOString(),
            resultBy: unprovenResultBy(load.trackingStartedAt).toISOString(),
          }),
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
                returned: returnedByLoad.get(load.id) === true,
              },
        driverFirstName:
          (load.status === "linked" || load.status === "tracking") && driverDeletedAt === null
            ? driverFirstName(driverName)
            : null,
        timeline: loadTimeline({
          load: {
            createdAt: load.createdAt,
            paidAt: load.paidAt,
            trackingStartedAt: load.trackingStartedAt,
            shipperClosedAt: load.shipperClosedAt,
            closedAt: load.closedAt,
          },
          codes: codesByLoad.get(load.id) ?? [],
          addressEdits: addressEditsByLoad.get(load.id) ?? [],
          receiptTakenAt,
          outcomeCorrectedAt: correctionsByLoad.get(load.id) ?? null,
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

  /** Every address correction of the listed loads in a single query, in creation order. */
  private async addressEditsByLoad(loadIds: string[]): Promise<Map<string, TimelineAddressEdit[]>> {
    const rows = await this.database.db
      .select({ loadId: loadAddressEdits.loadId, createdAt: loadAddressEdits.createdAt })
      .from(loadAddressEdits)
      .where(inArray(loadAddressEdits.loadId, loadIds))
      .orderBy(asc(loadAddressEdits.createdAt), asc(loadAddressEdits.id));
    const byLoad = new Map<string, TimelineAddressEdit[]>();
    for (const row of rows) {
      const edits = byLoad.get(row.loadId) ?? [];
      edits.push({ createdAt: row.createdAt });
      byLoad.set(row.loadId, edits);
    }
    return byLoad;
  }

  /** Outcome corrections by support of the listed loads (Part 28), at their creation time. */
  private async outcomeCorrectionsByLoad(loadIds: string[]): Promise<Map<string, Date>> {
    const rows = await this.database.db
      .select({
        loadId: loadOutcomeCorrections.loadId,
        createdAt: loadOutcomeCorrections.createdAt,
      })
      .from(loadOutcomeCorrections)
      .where(inArray(loadOutcomeCorrections.loadId, loadIds));
    return new Map(rows.map((row) => [row.loadId, row.createdAt]));
  }

  /** Only in tracking: every point for the coverage, the newest 5000 for the other numbers. */
  private liveOf(
    load: typeof loads.$inferSelect,
    now: number,
    points: readonly TrackingPointReading[],
    holes: LiveCoverageHoles | undefined,
  ): LoadLive | null {
    if (load.status !== "tracking" || !load.trackingStartedAt) return null;
    const startedAt = load.trackingStartedAt.getTime();
    const coverageNow = Math.min(now, trackingEndsAt(load.trackingStartedAt).getTime());
    return liveNumbers({
      startedAt,
      now,
      points: points.map((point) => ({
        at: point.recordedAt.getTime(),
        lat: point.lat,
        lng: point.lng,
      })),
      dropoff: { lat: load.dropoffLat, lng: load.dropoffLng },
      coveragePercent: liveCoveragePercent({
        startedAt,
        now: coverageNow,
        firstAt: holes?.firstAt ?? null,
        lastAt: holes?.lastAt ?? null,
        gaps: holes?.gaps ?? [],
      }),
    });
  }
}
