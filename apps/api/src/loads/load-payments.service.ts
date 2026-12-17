import {
  type BeforeApplicationShutdown,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  UnauthorizedException,
} from "@nestjs/common";
import { type ApiError, type CreateLoadRequest, type LoadQuote, RULES } from "@rastreio/shared";
import { and, count, eq, isNull } from "drizzle-orm";
import { PeriodicTask } from "../common/periodic-task.js";
import { DatabaseService, type DbExecutor } from "../db/database.service.js";
import { loads, pixCharges, users } from "../db/schema.js";
import { PixChargesService } from "../payments/pix-charges.service.js";
import { PixProviderRejectedError, PixProviderUnavailableError } from "../payments/pix-errors.js";
import { PixProvider } from "../payments/pix-provider.js";
import { quoteLoad } from "../payments/quote-load.js";
import { ShipperCreditService } from "../payments/shipper-credit.service.js";
import { markLoadPaid, markLoadPaymentExpired } from "./load-state.js";

/** [A CONFIRMAR] Unpaid loads a shipper may have at once. */
export const MAX_LOADS_AWAITING_PAYMENT = 3;
const EXPIRY_EVERY_MS = 60 * 1000;
const EXPIRY_BATCH = 100;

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
@Injectable()
export class LoadPaymentsService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly expiry = new PeriodicTask(
    () => this.expireUnpaid(),
    EXPIRY_EVERY_MS,
    new Logger(LoadPaymentsService.name),
  );

  constructor(
    private readonly database: DatabaseService,
    private readonly charges: PixChargesService,
    private readonly credit: ShipperCreditService,
    private readonly provider: PixProvider,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.expiry.start();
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

  /** Ends every charge past its deadline, one short transaction per batch. No network calls. */
  async expireUnpaid(): Promise<void> {
    let expired: number;
    do {
      expired = await this.database.db.transaction(async (tx) => {
        const loadIds = await this.charges.expireDue(tx, EXPIRY_BATCH);
        for (const loadId of loadIds) await this.expireLoad(tx, loadId);
        return loadIds.length;
      });
    } while (expired > 0);
  }

  private save(shipperId: string, request: CreateLoadRequest): Promise<CreatedLoad> {
    return this.database.db.transaction(async (tx) => {
      // Serializes the creations of one shipper, so the cap and the balance read stay true.
      const [user] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, shipperId), isNull(users.deletedAt)))
        .for("no key update");
      if (!user) {
        const body: ApiError = { code: "unauthorized" };
        throw new UnauthorizedException(body);
      }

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

  /** A provider failure undoes the load; `create` then answers from the state of the charge. */
  private async issue(loadId: string, chargeId: string): Promise<void> {
    try {
      await this.charges.issue(chargeId);
    } catch (error: unknown) {
      const unavailable = error instanceof PixProviderUnavailableError;
      if (!unavailable && !(error instanceof PixProviderRejectedError)) throw error;
      await this.database.db.transaction(async (tx) => {
        // False: another request issued it, or the expiry ended it. Nothing to undo.
        if (await this.charges.fail(tx, chargeId)) await this.expireLoad(tx, loadId);
      });
      // A refusal is our bug: `500`. Being down is the `503` of `create`.
      if (!unavailable) throw error;
    }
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
