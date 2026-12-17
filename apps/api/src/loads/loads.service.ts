import { Injectable, NotFoundException } from "@nestjs/common";
import type { ApiError, Load } from "@rastreio/shared";
import { and, desc, eq, gt, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service.js";
import { loadCodes, loads, pixCharges } from "../db/schema.js";

const LIST_LIMIT = 100;

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

/** Reads of a shipper's own loads. */
@Injectable()
export class LoadsService {
  constructor(private readonly database: DatabaseService) {}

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
   * A load with a `failed` charge is left out: it is what remains of a creation answered with `503`,
   * whose Pix the shipper never saw.
   */
  private async find(shipperId: string, filter?: SQL): Promise<Load[]> {
    const rows = await this.database.db
      .select({ load: loads, charge: pixCharges, code: loadCodes.code })
      .from(loads)
      .leftJoin(pixCharges, eq(pixCharges.loadId, loads.id))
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
    return rows.map(({ load, charge, code }) => ({
      id: load.id,
      status: load.status,
      outcome: load.outcome,
      priceCents: load.priceCents,
      creditAppliedCents: load.creditAppliedCents,
      pickup: { address: load.pickupAddress, lat: load.pickupLat, lng: load.pickupLng },
      dropoff: { address: load.dropoffAddress, lat: load.dropoffLat, lng: load.dropoffLng },
      createdAt: load.createdAt.toISOString(),
      paidAt: load.paidAt?.toISOString() ?? null,
      ...(load.shipperClosedAt && { shipperClosedAt: load.shipperClosedAt.toISOString() }),
      code: load.status === "paid" ? code : null,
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
    }));
  }
}
