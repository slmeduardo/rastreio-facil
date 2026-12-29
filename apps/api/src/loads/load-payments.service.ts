import {
  type BeforeApplicationShutdown,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  UnauthorizedException,
} from "@nestjs/common";
import { type ApiError, type CreateLoadRequest, type LoadQuote, RULES } from "@rastreio/shared";
import { and, count, eq, isNull, lte, sql } from "drizzle-orm";
import { BATCH_SIZE, drainInBatches } from "../common/drain-in-batches.js";
import { PeriodicTask } from "../common/periodic-task.js";
import { describeError } from "../common/safe-exception.filter.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { loadCodes, loads, pixChargeReversals, pixCharges, users } from "../db/schema.js";
import { PIX_EXPIRY_GRACE_MINUTES, PixChargesService } from "../payments/pix-charges.service.js";
import { PixProviderRejectedError, PixProviderUnavailableError } from "../payments/pix-errors.js";
import {
  type PixChargeState,
  PixProvider,
  type PixReversal,
  type PixWebhookRequest,
} from "../payments/pix-provider.js";
import { type PixPaymentDisposition, PixRecordsService } from "../payments/pix-records.service.js";
import { pixTxid } from "../payments/pix-txid.js";
import { quoteLoad } from "../payments/quote-load.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";
import { markLoadPaid, markLoadPaymentExpired } from "./load-state.js";

/** [A CONFIRMAR] Unpaid loads a shipper may have at once. */
export const MAX_LOADS_AWAITING_PAYMENT = 3;
const EXPIRY_EVERY_MS = 60 * 1000;
const EXPIRY_BATCH = 100;
const MAX_PROVIDER_CHECKS = 50;

/**
 * Whether a payment counts as made in time: by the provider's time, up to the deadline plus the
 * expiry grace (the provider may accept a Pix a few seconds after our deadline). With no provider
 * time, `withoutPaidAt` decides (the webhook trusts it, the expiry run does not).
 */
function paidInTime(expiresAt: Date, paidAt: Date | null, withoutPaidAt: boolean): boolean {
  if (paidAt === null) return withoutPaidAt;
  return paidAt.getTime() <= expiresAt.getTime() + PIX_EXPIRY_GRACE_MINUTES * 60_000;
}

/** `503 pix_unavailable`: no Pix was issued, and the load of this submission was undone. */
export class PixUnavailableException extends HttpException {
  constructor() {
    const body: ApiError = { code: "pix_unavailable" };
    super(body, HttpStatus.SERVICE_UNAVAILABLE);
  }
}

export interface CreatedLoad {
  loadId: string;
  /** False when the `requestId` had already created the load. */
  created: boolean;
}

/** Everything that changes a load together with its money (rules 4.2, 4.3 and 5.1). */
/**
 * A `paid` load with no code left to use: its code ran out, or a second driver gave up (rule 5.6)
 * and the validity of the last code passed. A returned Pix without an active code is for support.
 */
const codeRanOut = sql`${loads.status} = 'paid'
  and exists (select 1 from ${loadCodes} c where c.load_id = ${loads.id} and c.expires_at <= now())
  and not exists (select 1 from ${loadCodes} c where c.load_id = ${loads.id} and c.expires_at > now())
  and (
    exists (select 1 from ${loadCodes} c where c.load_id = ${loads.id} and c.status = 'active')
    or not exists (
      select 1 from ${pixCharges} p join ${pixChargeReversals} r on r.charge_id = p.id
      where p.load_id = ${loads.id}
    )
  )`;

@Injectable()
export class LoadPaymentsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(LoadPaymentsService.name);
  private readonly expiry = new PeriodicTask(
    async () => {
      await this.expireUnpaid();
      await this.expireUnusedCodes();
    },
    EXPIRY_EVERY_MS,
    new Logger(LoadPaymentsService.name),
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly charges: PixChargesService,
    private readonly credit: ShipperCreditService,
    private readonly provider: PixProvider,
    private readonly records: PixRecordsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    // The first run may wait on the provider (up to 50 checks), so the API does not wait for it.
    await this.expiry.start({ awaitFirstRun: false });
  }

  async beforeApplicationShutdown(): Promise<void> {
    await this.expiry.stop();
  }

  async quote(shipperId: string, executor: DbExecutor = this.database.db): Promise<LoadQuote> {
    return quoteLoad({
      priceCents: RULES.LOAD_PRICE_CENTS,
      creditBalanceCents: await this.credit.balance(executor, shipperId),
      inboundFeeCents: (baseCents) => this.provider.inboundFeeCents(baseCents),
    });
  }

  /**
   * Saves the load and its money in one transaction, then asks the provider for the Pix with none
   * open. A repeated `requestId` returns the same load and charges nothing again; if its Pix was
   * never issued, it is asked for now.
   */
  async create(shipperId: string, request: CreateLoadRequest): Promise<CreatedLoad> {
    const { loadId, created } = await this.save(shipperId, request);
    const charge = await this.chargeOf(loadId);
    if (charge?.status === "creating") await this.issue(loadId, charge.id);
    if ((await this.chargeOf(loadId))?.status === "failed") throw new PixUnavailableException();
    return { loadId, created };
  }

  /**
   * `paid`/`linked → closed (cancelled)`, giving the price back as credit in the same transaction
   * (rule 5.5). Repeating it changes nothing. A load whose Pix was returned gives no credit (rule
   * 2.3): that case goes to support.
   */
  async cancel(shipperId: string, loadId: string): Promise<void> {
    await this.database.db.transaction(async (tx) => {
      await this.lockShipper(tx, shipperId);
      const [load] = await tx
        .select({ status: loads.status, outcome: loads.outcome, priceCents: loads.priceCents })
        .from(loads)
        .where(and(eq(loads.id, loadId), eq(loads.shipperId, shipperId)))
        .for("update");
      if (!load) {
        const body: ApiError = { code: "not_found" };
        throw new NotFoundException(body);
      }
      if (load.outcome === "cancelled") return;
      if (
        (load.status !== "paid" && load.status !== "linked") ||
        (await this.records.wasReturned(tx, loadId))
      ) {
        const body: ApiError = { code: "load_not_cancellable" };
        throw new ConflictException(body);
      }
      await tx
        .update(loads)
        .set({ status: "closed", outcome: "cancelled", closedAt: sql`now()` })
        .where(eq(loads.id, loadId));
      await tx
        .update(loadCodes)
        .set({ status: "revoked" })
        .where(and(eq(loadCodes.loadId, loadId), eq(loadCodes.status, "active")));
      await this.credit.grantForCancelledLoad(tx, {
        id: loadId,
        shipperId,
        priceCents: load.priceCents,
      });
    });
  }

  /**
   * A webhook is only a notice: the state and the amount come from the provider. Repeated, unknown
   * or already applied notices change nothing; a failure throws, so the provider sends it again.
   * Throws `PixWebhookSignatureError`.
   */
  async handleWebhook(request: PixWebhookRequest): Promise<void> {
    const event = this.provider.verifyWebhook(request);
    if (!event) return;
    const chargeId = await this.charges.findByProviderId(event.providerChargeId);
    if (!chargeId) return;
    const state = await this.provider.getCharge(event.providerChargeId);
    // Nothing happened yet: the event is not kept, so a redelivery is read again.
    if (!state || (state.status !== "paid" && state.reversals.length === 0)) return;

    const forSupport = await this.database.db.transaction(async (tx) => {
      if (!(await this.records.claimEvent(tx, event.eventId))) return [];
      // Lock order: the load first, then its charge (the same order as every other flow).
      await this.lockLoadForCharge(tx, chargeId);
      const charge = await this.charges.lock(tx, chargeId);
      const lines = state.status === "paid" ? await this.receive(tx, charge, state) : [];
      lines.push(...(await this.recordReversals(tx, charge, state.reversals)));
      return lines;
    });
    // After the commit, with nothing from the payload but ids and amounts.
    for (const line of forSupport) {
      this.logger.warn(`Pix for support: txid=${pixTxid(chargeId)} ${line}`);
    }
  }

  /**
   * Ends every due charge, one short transaction per charge and no network call inside one. Charges
   * never sent to the provider expire at once. Each `pending` charge is asked about first, outside
   * any transaction, at most 50 per run (oldest first): a payment within the deadline and grace is
   * applied as the webhook would, a later one is recorded as late; a provider failure leaves the
   * charge for the next run until 24 h after the deadline. A charge that fails is logged and the run
   * goes on.
   */
  async expireUnpaid(): Promise<void> {
    const failed = new Set<string>();
    for (;;) {
      const due = await this.charges.dueCharges(EXPIRY_BATCH, {
        atProvider: false,
        excludeIds: [...failed],
      });
      if (due.length === 0) break;
      for (const charge of due) {
        if (!(await this.expiryStep(charge.id, () => this.expireCharge(charge.id)))) {
          failed.add(charge.id);
        }
      }
    }
    const asked = await this.charges.dueCharges(MAX_PROVIDER_CHECKS, { atProvider: true });
    for (const charge of asked) {
      await this.expiryStep(charge.id, () => this.expirePendingCharge(charge));
    }
  }

  /** Runs one charge's step; an error is logged with the txid only. False when it threw. */
  private async expiryStep(chargeId: string, step: () => Promise<unknown>): Promise<boolean> {
    try {
      await step();
      return true;
    } catch (error) {
      this.logger.error(`Pix expiry failed: txid=${pixTxid(chargeId)} ${describeError(error)}`);
      return false;
    }
  }

  private async expirePendingCharge(charge: {
    id: string;
    providerChargeId: string | null;
    overdue24h: boolean;
  }): Promise<void> {
    if (charge.providerChargeId === null) {
      await this.expireCharge(charge.id);
      return;
    }
    let state: PixChargeState | null;
    try {
      state = await this.provider.getCharge(charge.providerChargeId);
    } catch (error) {
      if (!charge.overdue24h) {
        this.logger.warn(
          `Pix expiry waits for the provider: txid=${pixTxid(charge.id)} ${describeError(error)}`,
        );
        return;
      }
      if (await this.expireCharge(charge.id)) {
        this.logger.warn(
          `Pix for support: txid=${pixTxid(charge.id)} expired_without_provider_answer`,
        );
      }
      return;
    }
    if (state?.status === "paid") {
      await this.applyProviderPayment(charge.id, state);
      return;
    }
    await this.expireCharge(charge.id);
  }

  /**
   * Applies a provider-confirmed payment under the charge lock, as the webhook does: within the
   * deadline it pays the load, later (or with no provider time) it is recorded as late. A charge
   * another run already expired still gets the payment recorded.
   */
  private async applyProviderPayment(chargeId: string, state: PixChargeState): Promise<void> {
    const forSupport = await this.database.db.transaction(async (tx) => {
      // Lock order: the load first, then its charge (the same order as every other flow).
      await this.lockLoadForCharge(tx, chargeId);
      const charge = await this.charges.lock(tx, chargeId);
      const lines = await this.receive(tx, charge, state, false);
      lines.push(...(await this.recordReversals(tx, charge, state.reversals)));
      // An amount mismatch records the payment for support but does not pay the load.
      const loadId = await this.charges.expire(tx, chargeId);
      if (loadId) await this.expireLoad(tx, loadId);
      return lines;
    });
    for (const line of forSupport) {
      this.logger.warn(`Pix for support: txid=${pixTxid(chargeId)} ${line}`);
    }
  }

  /** Expires one charge and its load in a single transaction. False if it was no longer open. */
  private async expireCharge(chargeId: string): Promise<boolean> {
    return this.database.db.transaction(async (tx) => {
      await this.lockLoadForCharge(tx, chargeId);
      const loadId = await this.charges.expire(tx, chargeId);
      if (!loadId) return false;
      await this.expireLoad(tx, loadId);
      return true;
    });
  }

  /**
   * Records new reversals; when the load's Pix went back, revokes its active code and, if the load
   * was paid and had no driver yet, closes it as cancelled without any credit (part 27), all in the
   * same transaction. The caller already locked the load before the charge (the webhook's order);
   * the load status is read again under that lock before deciding to cancel.
   */
  private async recordReversals(
    tx: DbExecutor,
    charge: { id: string; loadId: string },
    reversals: PixReversal[],
  ): Promise<string[]> {
    if (reversals.length === 0) return [];
    const lines: string[] = [];
    for (const reversal of await this.records.addReversals(tx, charge.id, reversals)) {
      lines.push(
        `reversal_${reversal.reason} endToEndId=${reversal.endToEndId} cents=${reversal.amountCents}`,
      );
    }
    // Giving back a duplicate or late payment leaves the load's own Pix in place.
    if (await this.records.wasReturned(tx, charge.loadId)) {
      await tx
        .update(loadCodes)
        .set({ status: "revoked" })
        .where(and(eq(loadCodes.loadId, charge.loadId), eq(loadCodes.status, "active")));
      const [load] = await tx
        .select({ status: loads.status, driverId: loads.driverId })
        .from(loads)
        .where(eq(loads.id, charge.loadId))
        .for("update");
      if (load?.status === "paid" && load.driverId === null) {
        await tx
          .update(loads)
          .set({ status: "closed", outcome: "cancelled", closedAt: sql`now()` })
          .where(eq(loads.id, charge.loadId));
        lines.push(`Pix returned before link, cancelled: load=${charge.loadId}`);
      }
    }
    return lines;
  }

  /**
   * `paid → closed (code_expired)` for the codes nobody used in time, giving the price back as
   * credit in the same transaction (rule 5.2). As in `cancel`, a load whose Pix was returned gives
   * no credit: only its code expires and the load goes to support.
   */
  async expireUnusedCodes(): Promise<void> {
    await drainInBatches(
      () =>
        this.database.db
          .select({ id: loads.id, shipperId: loads.shipperId })
          .from(loads)
          .where(codeRanOut)
          .limit(BATCH_SIZE),
      ({ id, shipperId }) => this.expireCode(shipperId, id),
      this.logger,
    );
  }

  private async expireCode(shipperId: string, loadId: string): Promise<void> {
    const returned = await this.database.db.transaction(async (tx) => {
      await this.lockShipper(tx, shipperId);
      // A driver linking or a cancellation holds this lock; the status is read after it.
      const [load] = await tx
        .select({ priceCents: loads.priceCents })
        .from(loads)
        .where(and(eq(loads.id, loadId), codeRanOut))
        .for("update");
      if (!load) return false;
      // The charge lock comes before the code, in the webhook's order: load, charge, then code
      // (no deadlock).
      const returned = await this.records.wasReturned(tx, loadId);
      await tx
        .update(loadCodes)
        .set({ status: "expired" })
        .where(
          and(
            eq(loadCodes.loadId, loadId),
            eq(loadCodes.status, "active"),
            lte(loadCodes.expiresAt, sql`now()`),
          ),
        );
      if (returned) return true;
      await tx
        .update(loads)
        .set({ status: "closed", outcome: "code_expired", closedAt: sql`now()` })
        .where(eq(loads.id, loadId));
      await this.credit.grantForExpiredCode(tx, {
        id: loadId,
        shipperId,
        priceCents: load.priceCents,
      });
      return false;
    });
    if (returned) this.logger.warn(`Code expired on a returned Pix, for support: load=${loadId}`);
  }

  private save(shipperId: string, request: CreateLoadRequest): Promise<CreatedLoad> {
    return this.database.db.transaction(async (tx) => {
      // Serializes the creations of one shipper, so the cap and the balance read stay true.
      await this.lockShipper(tx, shipperId);

      const [existing] = await tx
        .select({ id: loads.id })
        .from(loads)
        .where(and(eq(loads.shipperId, shipperId), eq(loads.createRequestId, request.requestId)));
      if (existing) return { loadId: existing.id, created: false };

      const [pending] = await tx
        .select({ total: count() })
        .from(loads)
        .where(and(eq(loads.shipperId, shipperId), eq(loads.status, "awaiting_payment")));
      if ((pending?.total ?? 0) >= MAX_LOADS_AWAITING_PAYMENT) {
        const body: ApiError = { code: "too_many_pending_loads" };
        throw new ConflictException(body);
      }

      const quote = await this.quote(shipperId, tx);
      if (quote.pixTotalCents !== request.expectedPixTotalCents) {
        const body: ApiError = { code: "quote_changed" };
        throw new ConflictException(body);
      }

      const { pickup, dropoff } = request;
      const [load] = await tx
        .insert(loads)
        .values({
          shipperId,
          createRequestId: request.requestId,
          name: request.name ?? null,
          priceCents: quote.priceCents,
          creditAppliedCents: quote.creditAppliedCents,
          driverRewardCents: RULES.DRIVER_REWARD_CENTS,
          platformShareCents: RULES.PLATFORM_SHARE_CENTS,
          pickupAddress: pickup.address,
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          dropoffAddress: dropoff.address,
          dropoffLat: dropoff.lat,
          dropoffLng: dropoff.lng,
        })
        .returning({ id: loads.id });
      if (!load) throw new Error("insert returned no row");
      await this.credit.applyToLoad(tx, {
        id: load.id,
        shipperId,
        creditAppliedCents: quote.creditAppliedCents,
      });
      if (quote.pixBaseCents === 0) {
        await markLoadPaid(tx, load.id);
      } else {
        await this.charges.open(tx, {
          loadId: load.id,
          baseCents: quote.pixBaseCents,
          feeCents: quote.pixFeeCents,
          totalCents: quote.pixTotalCents,
        });
      }
      return { loadId: load.id, created: true };
    });
  }

  /** The first lock of every flow that moves the shipper's money. `401` once deleted. */
  private async lockShipper(tx: DbExecutor, shipperId: string): Promise<void> {
    const [user] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, shipperId), isNull(users.deletedAt)))
      .for("no key update");
    if (!user) {
      const body: ApiError = { code: "unauthorized" };
      throw new UnauthorizedException(body);
    }
  }

  /** A provider failure undoes the load; `create` then answers from the state of the charge. */
  private async issue(loadId: string, chargeId: string): Promise<void> {
    try {
      await this.charges.issue(chargeId);
    } catch (error: unknown) {
      const unavailable = error instanceof PixProviderUnavailableError;
      if (!unavailable && !(error instanceof PixProviderRejectedError)) throw error;
      await this.database.db.transaction(async (tx) => {
        await this.lockLoad(tx, loadId);
        // False: another request issued it, or the expiry ended it. Nothing to undo.
        if (await this.charges.fail(tx, chargeId)) await this.expireLoad(tx, loadId);
      });
      // A refusal is our bug: `500`. Being down is the `503` of `create`.
      if (!unavailable) throw error;
    }
  }

  /**
   * Applies the first payment of an open charge; every other one is only recorded. The charge turns
   * `paid` while the load still waits (database guard). Returns what support must see.
   */
  private async receive(
    tx: DbExecutor,
    locked: Awaited<ReturnType<PixChargesService["lock"]>>,
    state: PixChargeState,
    inTimeWithoutPaidAt = true,
  ): Promise<string[]> {
    if (state.endToEndIds.length === 0) throw new Error("paid charge with no payment");
    let charge = locked;
    if (
      charge.status === "pending" &&
      !paidInTime(charge.expiresAt, state.paidAt, inTimeWithoutPaidAt)
    ) {
      // Paid after the deadline and grace: the charge expires first, so the payment is late.
      const loadId = await this.charges.expire(tx, charge.id);
      if (loadId) await this.expireLoad(tx, loadId);
      charge = { ...charge, status: "expired" };
    }
    const matches = state.totalCents === charge.totalCents;
    const applies = charge.status === "pending" && matches;
    if (applies) {
      if (!(await this.charges.confirm(tx, charge.id))) throw new Error("charge is not pending");
      await markLoadPaid(tx, charge.loadId);
    }

    const forSupport: string[] = [];
    for (const [index, endToEndId] of state.endToEndIds.entries()) {
      let disposition: PixPaymentDisposition;
      if (applies) disposition = index === 0 ? "applied" : "duplicate";
      else if (charge.status === "paid") disposition = "duplicate";
      else if (charge.status === "pending") disposition = "amount_mismatch";
      else disposition = "late";
      const added = await this.records.addPayment(tx, {
        chargeId: charge.id,
        endToEndId,
        amountCents: state.totalCents,
        disposition,
        paidAt: state.paidAt,
      });
      if (added && disposition !== "applied") {
        forSupport.push(`${disposition} endToEndId=${endToEndId} cents=${state.totalCents}`);
      }
    }
    return forSupport;
  }

  /** Locks the load of a charge before the charge itself (the webhook's order: loads → pix_charges). */
  private async lockLoadForCharge(tx: DbExecutor, chargeId: string): Promise<void> {
    const [charge] = await tx
      .select({ loadId: pixCharges.loadId })
      .from(pixCharges)
      .where(eq(pixCharges.id, chargeId));
    if (!charge) throw new Error("charge not found");
    await this.lockLoad(tx, charge.loadId);
  }

  private async lockLoad(tx: DbExecutor, loadId: string): Promise<void> {
    await tx.select({ id: loads.id }).from(loads).where(eq(loads.id, loadId)).for("update");
  }

  /** The load leaves `awaiting_payment` before the credit goes back (database guard). */
  private async expireLoad(tx: DbExecutor, loadId: string): Promise<void> {
    const load = await markLoadPaymentExpired(tx, loadId);
    if (load) await this.credit.releaseFromLoad(tx, load);
  }

  private async chargeOf(loadId: string) {
    const [charge] = await this.database.db
      .select({ id: pixCharges.id, status: pixCharges.status })
      .from(pixCharges)
      .where(eq(pixCharges.loadId, loadId));
    return charge;
  }
}
