import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { ApiError, EditLoadAddressesRequest, LoadPlace } from "@rastreio/shared";
import { and, eq } from "drizzle-orm";
import { DatabaseService } from "../db/database.service.js";
import { loadAddressEdits, loads } from "../db/schema.js";

const MAX_ADDRESS_EDITS = 2;

function notFound(): NotFoundException {
  const body: ApiError = { code: "not_found" };
  return new NotFoundException(body);
}

function invalidBody(fields: string[]): BadRequestException {
  const body: ApiError = { code: "invalid_body", fields };
  return new BadRequestException(body);
}

function addressesLocked(): ConflictException {
  const body: ApiError = { code: "addresses_locked" };
  return new ConflictException(body);
}

function editsExhausted(): ConflictException {
  const body: ApiError = { code: "address_edits_exhausted" };
  return new ConflictException(body);
}

const samePlace = (a: LoadPlace, b: LoadPlace) =>
  a.address === b.address && a.lat === b.lat && a.lng === b.lng;

/**
 * Corrects the pickup or dropoff before tracking starts (section 5.4): at most 2 corrections,
 * each counting once even when both points change. The load row lock serializes corrections,
 * driver swaps and the tracking start.
 */
@Injectable()
export class LoadAddressEditsService {
  constructor(private readonly database: DatabaseService) {}

  async byShipper(
    shipperId: string,
    loadId: string,
    request: EditLoadAddressesRequest,
  ): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      const [load] = await tx
        .select()
        .from(loads)
        .where(and(eq(loads.id, loadId), eq(loads.shipperId, shipperId)))
        .for("update");
      if (!load) throw notFound();
      if (load.status !== "paid" && load.status !== "linked") throw addressesLocked();
      if (load.addressEdits >= MAX_ADDRESS_EDITS) throw editsExhausted();

      const current: Record<"pickup" | "dropoff", LoadPlace> = {
        pickup: { address: load.pickupAddress, lat: load.pickupLat, lng: load.pickupLng },
        dropoff: { address: load.dropoffAddress, lat: load.dropoffLat, lng: load.dropoffLng },
      };
      const fields = ["pickup", "dropoff"] as const;
      const changed: { field: "pickup" | "dropoff"; from: LoadPlace; to: LoadPlace }[] = [];
      for (const field of fields) {
        const to = request[field];
        if (!to) continue;
        const from = current[field];
        if (samePlace(from, to)) continue;
        changed.push({ field, from, to });
      }
      if (changed.length === 0) {
        throw invalidBody(fields.filter((field) => request[field] !== undefined));
      }

      const update: Partial<typeof loads.$inferInsert> = { addressEdits: load.addressEdits + 1 };
      for (const { field, to } of changed) {
        if (field === "pickup") {
          update.pickupAddress = to.address;
          update.pickupLat = to.lat;
          update.pickupLng = to.lng;
        } else {
          update.dropoffAddress = to.address;
          update.dropoffLat = to.lat;
          update.dropoffLng = to.lng;
        }
      }
      await tx.update(loads).set(update).where(eq(loads.id, loadId));
      await tx.insert(loadAddressEdits).values(
        changed.map(({ field, from, to }) => ({
          loadId,
          field,
          fromAddress: from.address,
          fromLat: from.lat,
          fromLng: from.lng,
          toAddress: to.address,
          toLat: to.lat,
          toLng: to.lng,
        })),
      );
    });
  }
}
