import { Injectable, UnauthorizedException } from "@nestjs/common";
import type { AccountExport, ApiError, AuthUser, ExportedLoad, LoadPlace } from "@rastreio/shared";
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { DatabaseService } from "../db/database.service.js";
import {
  deliveryReceipts,
  driverWalletEntries,
  loadAddressEdits,
  loadCodes,
  loads,
  pixCharges,
  shipperCreditEntries,
  termsAcceptances,
  trackingPoints,
  userDevices,
  users,
  withdrawals,
} from "../db/schema.js";
import { ThrottleService } from "./throttle.service.js";

const exportedAt = () => new Date().toISOString();

const place = (address: string, lat: number, lng: number): LoadPlace => ({ address, lat, lng });

type ExportedAddressEdit = {
  field: "pickup" | "dropoff";
  from: LoadPlace;
  to: LoadPlace;
  at: string;
};

/**
 * Builds the account data export (`GET /auth/account/export`, rule 13). Only the requesting
 * account's own data: never a password hash, session, token, load code or another account's name,
 * email or id. A shipper exports their own loads, Pix charges and credit ledger; a driver exports the
 * loads they drove (current `loads.driver_id` or a `load_codes.used_by`, which keeps past loads after
 * a swap only for the driver who drove them), their wallet and withdrawals, and the points still
 * stored for those loads. A load a driver was released from (code revoked by `shipper` or `idle`)
 * carries only its id and link/release dates (part 22), and so does one the driver gave up. Tracking consent is exported only by the
 * driver who drove the load to the end, never by the shipper nor for a load released before them.
 * Receipts carry metadata only, never the photo.
 */
@Injectable()
export class AccountExportService {
  constructor(
    private readonly database: DatabaseService,
    private readonly throttle: ThrottleService,
  ) {}

  async export(user: AuthUser): Promise<AccountExport> {
    await this.throttle.hit("export_account_email", { email: user.email, ip: "" });

    const db = this.database.db;
    const [account] = await db
      .select({
        id: users.id,
        role: users.role,
        name: users.name,
        email: users.email,
        createdAt: users.createdAt,
        emailVerifiedAt: users.emailVerifiedAt,
        notifyByEmail: users.notifyByEmail,
      })
      .from(users)
      .where(and(eq(users.id, user.id), isNull(users.deletedAt)))
      .limit(1);
    if (!account) {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }

    const loadRows = await db
      .select()
      .from(loads)
      .where(
        account.role === "shipper"
          ? eq(loads.shipperId, account.id)
          : or(
              eq(loads.driverId, account.id),
              exists(
                db
                  .select({ one: sql`1` })
                  .from(loadCodes)
                  .where(and(eq(loadCodes.loadId, loads.id), eq(loadCodes.usedBy, account.id))),
              ),
            ),
      )
      .orderBy(desc(loads.createdAt), desc(loads.id));
    const loadIds = loadRows.map((load) => load.id);
    // A driver released before tracking keeps the load in the export as only id and dates (part
    // 22); a release where the same driver later drove it to the end is a full load.
    const releaseRows =
      account.role === "driver"
        ? await db
            .select({
              loadId: loadCodes.loadId,
              linkedAt: loadCodes.usedAt,
              releasedAt: loadCodes.revokedAt,
            })
            .from(loadCodes)
            .where(
              and(
                eq(loadCodes.usedBy, account.id),
                eq(loadCodes.status, "revoked"),
                // Released by the shipper or the idle rule, or given up by the driver.
                inArray(loadCodes.revokedBy, ["shipper", "idle", "driver"]),
                isNotNull(loadCodes.usedAt),
                isNotNull(loadCodes.revokedAt),
              ),
            )
            .orderBy(desc(loadCodes.revokedAt), desc(loadCodes.id))
        : [];
    const releasedByLoad = new Map<string, { linkedAt: Date; releasedAt: Date }>();
    for (const row of releaseRows) {
      if (row.linkedAt === null || row.releasedAt === null) continue;
      if (!releasedByLoad.has(row.loadId)) {
        releasedByLoad.set(row.loadId, { linkedAt: row.linkedAt, releasedAt: row.releasedAt });
      }
    }
    const releasedLoadIds = new Set(
      loadRows
        .filter(
          (load) =>
            account.role === "driver" &&
            load.driverId !== account.id &&
            releasedByLoad.has(load.id),
        )
        .map((load) => load.id),
    );
    const fullLoadIds = loadIds.filter((id) => !releasedLoadIds.has(id));
    // A driver released before tracking keeps the load in the export, but never the receipt or the
    // points of the driver who took it after them: only loads they drove carry those.
    const drovenLoadIds = loadRows
      .filter((load) => load.driverId === account.id)
      .map((load) => load.id);

    const [termRows, editRows, receiptRows, pointRows, deviceRows] = await Promise.all([
      db
        .select({
          version: termsAcceptances.termsVersion,
          at: termsAcceptances.acceptedAt,
        })
        .from(termsAcceptances)
        .where(eq(termsAcceptances.userId, account.id))
        .orderBy(asc(termsAcceptances.acceptedAt), asc(termsAcceptances.id)),
      fullLoadIds.length === 0
        ? Promise.resolve([])
        : db
            .select()
            .from(loadAddressEdits)
            .where(inArray(loadAddressEdits.loadId, fullLoadIds))
            .orderBy(asc(loadAddressEdits.createdAt), asc(loadAddressEdits.id)),
      fullLoadIds.length === 0
        ? Promise.resolve([])
        : db.select().from(deliveryReceipts).where(inArray(deliveryReceipts.loadId, fullLoadIds)),
      account.role !== "driver" || drovenLoadIds.length === 0
        ? Promise.resolve([])
        : db
            .select()
            .from(trackingPoints)
            .where(inArray(trackingPoints.loadId, drovenLoadIds))
            .orderBy(asc(trackingPoints.loadId), asc(trackingPoints.recordedAt)),
      db
        .select()
        .from(userDevices)
        .where(eq(userDevices.userId, account.id))
        .orderBy(asc(userDevices.firstSeenAt), asc(userDevices.id)),
    ]);

    const editsByLoad = new Map<string, ExportedAddressEdit[]>();
    for (const edit of editRows) {
      const edits = editsByLoad.get(edit.loadId) ?? [];
      edits.push({
        field: edit.field,
        from: place(edit.fromAddress, edit.fromLat, edit.fromLng),
        to: place(edit.toAddress, edit.toLat, edit.toLng),
        at: edit.createdAt.toISOString(),
      });
      editsByLoad.set(edit.loadId, edits);
    }

    const receiptByLoad = new Map(receiptRows.map((receipt) => [receipt.loadId, receipt]));
    const pointsByLoad = new Map<string, { recordedAt: string; lat: number; lng: number }[]>();
    for (const point of pointRows) {
      const points = pointsByLoad.get(point.loadId) ?? [];
      points.push({
        recordedAt: point.recordedAt.toISOString(),
        lat: point.lat,
        lng: point.lng,
      });
      pointsByLoad.set(point.loadId, points);
    }

    const exportedLoads: ExportedLoad[] = loadRows.map((load) => {
      if (releasedLoadIds.has(load.id)) {
        const released = releasedByLoad.get(load.id);
        if (!released) throw new Error("released load without release dates");
        return {
          id: load.id,
          linkedAt: released.linkedAt.toISOString(),
          releasedAt: released.releasedAt.toISOString(),
        };
      }
      const receipt =
        account.role === "driver" && load.driverId !== account.id
          ? undefined
          : receiptByLoad.get(load.id);
      return {
        id: load.id,
        name: load.name,
        status: load.status,
        outcome: load.outcome,
        pickup: place(load.pickupAddress, load.pickupLat, load.pickupLng),
        dropoff: place(load.dropoffAddress, load.dropoffLat, load.dropoffLng),
        priceCents: load.priceCents,
        createdAt: load.createdAt.toISOString(),
        trackingStartedAt: load.trackingStartedAt?.toISOString() ?? null,
        closedAt: load.closedAt?.toISOString() ?? null,
        closedBy: load.closedBy,
        addressEdits: editsByLoad.get(load.id) ?? [],
        receipt: receipt
          ? {
              takenAt: receipt.takenAt.toISOString(),
              lat: receipt.lat,
              lng: receipt.lng,
              photoDeletedAt: receipt.photoDeletedAt?.toISOString() ?? null,
            }
          : null,
        ...(account.role === "driver" && { points: pointsByLoad.get(load.id) ?? [] }),
      };
    });

    const consents: AccountExport["consents"] = [
      ...termRows.map((term) => ({
        kind: "terms" as const,
        version: term.version,
        at: term.at.toISOString(),
      })),
      // Only the driver who drove the load to the end exports its tracking consent (part 22): the
      // shipper never does, nor a released or withdrawn driver for the next driver's consent.
      ...(account.role === "driver"
        ? loadRows.flatMap((load) =>
            load.driverId === account.id && load.trackingConsentAt && load.trackingConsentVersion
              ? [
                  {
                    kind: "tracking" as const,
                    version: load.trackingConsentVersion,
                    at: load.trackingConsentAt.toISOString(),
                  },
                ]
              : [],
          )
        : []),
    ].sort((a, b) => a.at.localeCompare(b.at));

    const roleData =
      account.role === "shipper"
        ? await this.shipperMoney(account.id, loadIds)
        : await this.driverMoney(account.id);

    return {
      exportedAt: exportedAt(),
      account: {
        id: account.id,
        role: account.role,
        name: account.name,
        email: account.email,
        createdAt: account.createdAt.toISOString(),
        emailVerifiedAt: account.emailVerifiedAt?.toISOString() ?? null,
        notifyByEmail: account.notifyByEmail,
      },
      consents,
      loads: exportedLoads,
      devices: deviceRows.map((device) => ({
        installationId: device.installationId,
        platform: device.platform,
        osVersion: device.osVersion,
        appVersion: device.appVersion,
        firstSeenAt: device.firstSeenAt.toISOString(),
        lastSeenAt: device.lastSeenAt.toISOString(),
      })),
      ...roleData,
    };
  }

  private async shipperMoney(
    shipperId: string,
    loadIds: string[],
  ): Promise<Pick<AccountExport, "payments" | "credits">> {
    const db = this.database.db;
    const [payments, credits] = await Promise.all([
      loadIds.length === 0
        ? Promise.resolve([])
        : db
            .select({
              loadId: pixCharges.loadId,
              amountCents: pixCharges.totalCents,
              status: pixCharges.status,
              createdAt: pixCharges.createdAt,
              paidAt: pixCharges.paidAt,
            })
            .from(pixCharges)
            .where(inArray(pixCharges.loadId, loadIds))
            .orderBy(asc(pixCharges.createdAt), asc(pixCharges.id)),
      db
        .select({
          amountCents: shipperCreditEntries.amountCents,
          reason: shipperCreditEntries.kind,
          at: shipperCreditEntries.createdAt,
        })
        .from(shipperCreditEntries)
        .where(eq(shipperCreditEntries.shipperId, shipperId))
        .orderBy(asc(shipperCreditEntries.createdAt), asc(shipperCreditEntries.id)),
    ]);
    return {
      payments: payments.map((payment) => ({
        loadId: payment.loadId,
        amountCents: payment.amountCents,
        status: payment.status,
        createdAt: payment.createdAt.toISOString(),
        paidAt: payment.paidAt?.toISOString() ?? null,
      })),
      credits: credits.map((credit) => ({
        amountCents: credit.amountCents,
        reason: credit.reason,
        at: credit.at.toISOString(),
      })),
    };
  }

  private async driverMoney(driverId: string): Promise<Pick<AccountExport, "wallet">> {
    const db = this.database.db;
    const [entries, withdrawalRows] = await Promise.all([
      db
        .select({
          kind: driverWalletEntries.kind,
          amountCents: driverWalletEntries.amountCents,
          at: driverWalletEntries.createdAt,
        })
        .from(driverWalletEntries)
        .where(eq(driverWalletEntries.driverId, driverId))
        .orderBy(asc(driverWalletEntries.createdAt), asc(driverWalletEntries.id)),
      db
        .select({
          amountCents: withdrawals.amountCents,
          status: withdrawals.status,
          at: withdrawals.createdAt,
        })
        .from(withdrawals)
        .where(eq(withdrawals.driverId, driverId))
        .orderBy(asc(withdrawals.createdAt), asc(withdrawals.id)),
    ]);
    return {
      wallet: {
        entries: entries.map((entry) => ({
          kind: entry.kind,
          amountCents: entry.amountCents,
          at: entry.at.toISOString(),
        })),
        withdrawals: withdrawalRows.map((row) => ({
          amountCents: row.amountCents,
          status: row.status,
          at: row.at.toISOString(),
        })),
      },
    };
  }
}
