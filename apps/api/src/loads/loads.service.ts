import { Injectable, NotFoundException } from "@nestjs/common";
import type { ApiError, Load, LoadReceipt } from "@rastreio/shared";
import { and, desc, eq, gt, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service.js";
import { deliveryReceipts, loadCodes, loads, pixCharges } from "../db/schema.js";
import { ReceiptStorage } from "./receipt-storage.js";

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
    return rows.map(({ load, charge, code, receiptTakenAt }) => ({
      id: load.id,
      status: load.status,
      outcome: load.outcome,
      name: null,
      priceCents: load.priceCents,
      creditAppliedCents: load.creditAppliedCents,
      pickup: { address: load.pickupAddress, lat: load.pickupLat, lng: load.pickupLng },
      dropoff: { address: load.dropoffAddress, lat: load.dropoffLat, lng: load.dropoffLng },
      createdAt: load.createdAt.toISOString(),
      paidAt: load.paidAt?.toISOString() ?? null,
      ...(load.shipperClosedAt && { shipperClosedAt: load.shipperClosedAt.toISOString() }),
      ...(load.status === "closed" &&
        receiptTakenAt && { receiptTakenAt: receiptTakenAt.toISOString() }),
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
      timeline: [],
      live: null,
    }));
  }
}
