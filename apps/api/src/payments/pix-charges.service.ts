import { Injectable, Logger } from "@nestjs/common";
import { RULES } from "@rastreio/shared";
import { and, asc, eq, notInArray, sql } from "drizzle-orm";
import { describeError } from "../common/safe-exception.filter.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { isOpenPixCharge, pixCharges } from "../db/schema.js";
import { PixProvider } from "./pix-provider.js";
import { pixTxid } from "./pix-txid.js";

/** [A CONFIRMAR] How long after its deadline an unpaid charge is expired (late confirmations). */
export const PIX_EXPIRY_GRACE_MINUTES = 5;

/** Charges the provider knows of: `pending` with its id there, asked before they expire. */
const atProvider = sql`(${pixCharges.status} = 'pending' and ${pixCharges.providerChargeId} is not null)`;

/**
 * Open charges past their deadline and grace, oldest first, for one expiry run. `atProvider` picks
 * the charges to ask the provider about (true) or the ones that expire with no network call (false).
 */
export function dueChargesQuery(
  executor: DbExecutor,
  limit: number,
  options: { atProvider?: boolean; excludeIds?: readonly string[] } = {},
) {
  const conditions = [
    isOpenPixCharge(pixCharges.status),
    sql`${pixCharges.expiresAt} < now() - make_interval(mins => ${PIX_EXPIRY_GRACE_MINUTES})`,
  ];
  if (options.atProvider === true) conditions.push(atProvider);
  if (options.atProvider === false) conditions.push(sql`not ${atProvider}`);
  const excludeIds = options.excludeIds ?? [];
  if (excludeIds.length > 0) conditions.push(notInArray(pixCharges.id, [...excludeIds]));
  return executor
    .select({
      id: pixCharges.id,
      loadId: pixCharges.loadId,
      status: pixCharges.status,
      providerChargeId: pixCharges.providerChargeId,
      expiresAt: pixCharges.expiresAt,
      overdue24h: sql<boolean>`${pixCharges.expiresAt} < now() - interval '24 hours'`,
    })
    .from(pixCharges)
    .where(and(...conditions))
    .orderBy(asc(pixCharges.expiresAt))
    .limit(limit);
}

/**
 * The only code that writes `pix_charges` (section 4.2). The database accepts any move between the
 * states, so each method names the states it leaves from.
 */
@Injectable()
export class PixChargesService {
  private readonly logger = new Logger(PixChargesService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly provider: PixProvider,
  ) {}

  /** Saves the charge as `creating`; `issue` asks the provider after the commit. */
  async open(
    tx: DbExecutor,
    charge: { loadId: string; baseCents: number; feeCents: number; totalCents: number },
  ): Promise<string> {
    const [row] = await tx
      .insert(pixCharges)
      .values({
        ...charge,
        provider: this.provider.name,
        expiresAt: sql`now() + make_interval(mins => ${RULES.PIX_VALID_MINUTES})`,
      })
      .returning({ id: pixCharges.id });
    if (!row) throw new Error("insert returned no row");
    return row.id;
  }

  /**
   * Asks the provider for a `creating` charge and stores its answer (`pending`). Idempotent by the
   * `txid`. Does nothing for any other state or a deadline already past. Call it with no transaction
   * open: it goes to the network. Throws the errors of pix-errors.ts.
   */
  async issue(chargeId: string): Promise<void> {
    const [charge] = await this.database.db
      .select({
        totalCents: pixCharges.totalCents,
        secondsLeft: sql<number>`floor(extract(epoch from ${pixCharges.expiresAt} - now()))::int`,
      })
      .from(pixCharges)
      .where(and(eq(pixCharges.id, chargeId), eq(pixCharges.status, "creating")));
    if (!charge || charge.secondsLeft <= 0) return;

    const issued = await this.provider.createCharge({
      txid: pixTxid(chargeId),
      totalCents: charge.totalCents,
      expiresInSeconds: charge.secondsLeft,
    });
    const stored = await this.database.db
      .update(pixCharges)
      .set({ ...issued, status: "pending" })
      .where(and(eq(pixCharges.id, chargeId), eq(pixCharges.status, "creating")))
      .returning({ id: pixCharges.id });
    if (stored.length > 0) return;

    // Closed while the provider answered: a Pix of a closed charge must not stay payable.
    const [current] = await this.database.db
      .select({ status: pixCharges.status })
      .from(pixCharges)
      .where(eq(pixCharges.id, chargeId));
    if (current?.status === "failed" || current?.status === "expired") {
      try {
        await this.provider.cancelCharge(issued.providerChargeId);
      } catch (error: unknown) {
        this.logger.error(describeError(error));
      }
    }
  }

  /** `creating → failed`. False when the charge already left `creating`. */
  async fail(tx: DbExecutor, chargeId: string): Promise<boolean> {
    const rows = await tx
      .update(pixCharges)
      .set({ status: "failed" })
      .where(and(eq(pixCharges.id, chargeId), eq(pixCharges.status, "creating")))
      .returning({ id: pixCharges.id });
    return rows.length > 0;
  }

  /** Id of the charge the provider calls `providerChargeId`. */
  async findByProviderId(providerChargeId: string): Promise<string | undefined> {
    const [charge] = await this.database.db
      .select({ id: pixCharges.id })
      .from(pixCharges)
      .where(
        and(
          eq(pixCharges.provider, this.provider.name),
          eq(pixCharges.providerChargeId, providerChargeId),
        ),
      );
    return charge?.id;
  }

  /** Null until the provider issues it. */
  async providerChargeIdOfLoad(loadId: string): Promise<string | null> {
    const [charge] = await this.database.db
      .select({ providerChargeId: pixCharges.providerChargeId })
      .from(pixCharges)
      .where(eq(pixCharges.loadId, loadId));
    return charge?.providerChargeId ?? null;
  }

  /** `FOR UPDATE`: notices and the expiry of one charge happen one at a time. */
  async lock(tx: DbExecutor, chargeId: string) {
    const [charge] = await tx
      .select({
        id: pixCharges.id,
        loadId: pixCharges.loadId,
        status: pixCharges.status,
        totalCents: pixCharges.totalCents,
        expiresAt: pixCharges.expiresAt,
      })
      .from(pixCharges)
      .where(eq(pixCharges.id, chargeId))
      .for("update");
    if (!charge) throw new Error("charge not found");
    return charge;
  }

  /** `pending → paid`. False in any other state. The load must still be `awaiting_payment`. */
  async confirm(tx: DbExecutor, chargeId: string): Promise<boolean> {
    const rows = await tx
      .update(pixCharges)
      .set({ status: "paid", paidAt: sql`now()` })
      .where(and(eq(pixCharges.id, chargeId), eq(pixCharges.status, "pending")))
      .returning({ id: pixCharges.id });
    return rows.length > 0;
  }

  /** Due open charges past the deadline and grace, oldest first. */
  async dueCharges(
    limit: number,
    options: { atProvider: boolean; excludeIds?: readonly string[] },
  ) {
    return dueChargesQuery(this.database.db, limit, options);
  }

  /** `creating`/`pending → expired`, one charge at a time. Null when it already left an open state. */
  async expire(tx: DbExecutor, chargeId: string): Promise<string | null> {
    const [row] = await tx
      .update(pixCharges)
      .set({ status: "expired" })
      .where(and(eq(pixCharges.id, chargeId), isOpenPixCharge(pixCharges.status)))
      .returning({ loadId: pixCharges.loadId });
    return row?.loadId ?? null;
  }
}
