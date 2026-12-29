import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { type Env, FAKE_PIX_REQUIRES_LOCAL_DEV, isLocalDev } from "../config/env.js";
import type { Database } from "../db/database.service.js";
import {
  PixProviderRejectedError,
  PixProviderUnavailableError,
  PixWebhookSignatureError,
} from "./pix-errors.js";
import { grossUpFeeCents, type PixFeeSchedule } from "./pix-fee.js";
import {
  type PixChargeRequest,
  type PixChargeState,
  PixProvider,
  type PixProviderCharge,
  type PixReversal,
  type PixWebhookEvent,
  type PixWebhookRequest,
} from "./pix-provider.js";
import { PIX_SIGNATURE_HEADER, signPixWebhook, verifyPixSignature } from "./pix-signature.js";
import { PIX_TXID_PATTERN } from "./pix-txid.js";

const FEE: PixFeeSchedule = { fixedCents: 0, basisPoints: 99 };
const KEEP_AFTER_EXPIRY_MS = 60 * 60 * 1000;
const PIX_END_TO_END_ID_PATTERN = /^[A-Za-z0-9]{1,64}$/;

interface FakeRefund {
  paymentEndToEndId: string;
  amountCents: number;
  returnEndToEndId: string;
}

export interface FakePixCharge extends PixProviderCharge {
  totalCents: number;
  expiresAt: number;
  cancelled: boolean;
  paidAt: Date | null;
  endToEndIds: string[];
  reversals: PixReversal[];
}

/** Picks the only fields read from a notice; anything else (payer data) is dropped. */
const webhookSchema = z.object({
  eventId: z.string().min(1).max(128),
  providerChargeId: z.string().min(1).max(128),
});

const fakeEndToEndId = (prefix: "E" | "D") => `${prefix}${randomUUID().replaceAll("-", "")}`;

/** Simulated provider for local development and tests: no network, no money. */
export class FakePixProvider extends PixProvider {
  readonly name = "fake";
  private readonly charges = new Map<string, FakePixCharge>();
  private readonly refunds = new Map<string, FakeRefund>();
  private nextFailure: "unavailable" | "rejected" | undefined;
  private nextRefundFailure: "unavailable" | "rejected" | "timeout" | undefined;
  /** It signs and verifies itself, so the secret never leaves the process. */
  private readonly webhookSecret = randomBytes(32);
  private readonly database: Database | undefined;
  /** Tests only: shifts `balanceCents()` to force a shortfall in the reconciliation. */
  private balanceOffsetCents = 0;
  /** Tests only: offsets returned by the next `balanceCents()` calls, in order. */
  private balanceOffsetsQueue: number[] = [];
  private balanceReadsCount = 0;
  private balanceFailurePending = false;
  /** Tests only: how many upcoming `getCharge()` calls fail. */
  private getChargeFailures = 0;

  constructor(options: {
    nodeEnv: Env["NODE_ENV"];
    databaseUrl: string;
    database?: Database;
  }) {
    super();
    if (!isLocalDev(options.nodeEnv, options.databaseUrl)) {
      throw new Error(FAKE_PIX_REQUIRES_LOCAL_DEV);
    }
    this.database = options.database;
    new Logger(FakePixProvider.name).warn(
      "PIX_PROVIDER=fake: payments are simulated; no real money moves",
    );
  }

  inboundFeeCents(baseCents: number): number {
    return grossUpFeeCents(baseCents, FEE);
  }

  async createCharge(request: PixChargeRequest): Promise<PixProviderCharge> {
    const { txid, totalCents, expiresInSeconds } = request;
    if (
      !PIX_TXID_PATTERN.test(txid) ||
      !Number.isSafeInteger(totalCents) ||
      totalCents <= 0 ||
      !(expiresInSeconds > 0)
    ) {
      throw new PixProviderRejectedError();
    }
    const failure = this.nextFailure;
    this.nextFailure = undefined;
    if (failure === "unavailable") throw new PixProviderUnavailableError();
    if (failure === "rejected") throw new PixProviderRejectedError();

    this.prune();
    let charge = this.charges.get(txid);
    if (charge === undefined) {
      charge = {
        providerChargeId: `fake-${txid}`,
        copyPasteCode: `RASTREIO-SIMULADO-${txid}`,
        totalCents,
        expiresAt: Date.now() + expiresInSeconds * 1000,
        cancelled: false,
        paidAt: null,
        endToEndIds: [],
        reversals: [],
      };
      this.charges.set(txid, charge);
    } else if (charge.totalCents !== totalCents) {
      throw new PixProviderRejectedError();
    }
    return { providerChargeId: charge.providerChargeId, copyPasteCode: charge.copyPasteCode };
  }

  async cancelCharge(providerChargeId: string): Promise<void> {
    const charge = this.byProviderId(providerChargeId);
    if (charge) charge.cancelled = true;
  }

  verifyWebhook({ rawBody, headers }: PixWebhookRequest): PixWebhookEvent | null {
    if (!verifyPixSignature(this.webhookSecret, rawBody, headers[PIX_SIGNATURE_HEADER])) {
      throw new PixWebhookSignatureError();
    }
    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString("utf8"));
    } catch {
      return null;
    }
    return webhookSchema.safeParse(json).data ?? null;
  }

  async getCharge(providerChargeId: string): Promise<PixChargeState | null> {
    if (this.getChargeFailures > 0) {
      this.getChargeFailures -= 1;
      throw new PixProviderUnavailableError();
    }
    const charge = this.byProviderId(providerChargeId);
    if (!charge) return null;
    const paid = charge.endToEndIds.length > 0;
    return {
      status: paid ? "paid" : charge.cancelled ? "cancelled" : "pending",
      totalCents: charge.totalCents,
      paidAt: charge.paidAt,
      endToEndIds: [...charge.endToEndIds],
      reversals: charge.reversals.map((reversal) => ({ ...reversal })),
    };
  }

  /**
   * Simulates money arriving, even on a cancelled or expired charge (a late payment) or a paid one
   * (a duplicate). Returns the signed notice, or undefined for an unknown charge.
   */
  pay(providerChargeId: string, paidAt?: Date): PixWebhookRequest | undefined {
    const charge = this.byProviderId(providerChargeId);
    if (!charge) return undefined;
    charge.paidAt ??= paidAt ?? new Date();
    charge.endToEndIds.push(fakeEndToEndId("E"));
    return this.notice(providerChargeId);
  }

  /** Tests only: money going back. */
  reverse(
    providerChargeId: string,
    reversal: Pick<PixReversal, "amountCents" | "reason">,
  ): PixWebhookRequest | undefined {
    const charge = this.byProviderId(providerChargeId);
    if (!charge) return undefined;
    charge.reversals.push({ ...reversal, endToEndId: fakeEndToEndId("D") });
    return this.notice(providerChargeId);
  }

  /** Simulates a return of a received payment, idempotent by `refundId`. */
  async refundPayment(endToEndId: string, amountCents: number, refundId: string): Promise<string> {
    if (
      !PIX_END_TO_END_ID_PATTERN.test(endToEndId) ||
      !Number.isSafeInteger(amountCents) ||
      amountCents <= 0 ||
      refundId.length === 0 ||
      refundId.length > 128
    ) {
      throw new PixProviderRejectedError();
    }
    const failure = this.nextRefundFailure;
    this.nextRefundFailure = undefined;
    if (failure === "unavailable") throw new PixProviderUnavailableError();
    if (failure === "rejected") throw new PixProviderRejectedError();
    if (failure === "timeout") throw new Error("Pix provider request timed out");

    const existing = this.refunds.get(refundId);
    if (existing) {
      if (existing.paymentEndToEndId !== endToEndId || existing.amountCents !== amountCents) {
        throw new PixProviderRejectedError();
      }
      return existing.returnEndToEndId;
    }
    const returnEndToEndId = `D${createHash("sha256").update(refundId).digest("hex").slice(0, 32)}`;
    this.refunds.set(refundId, { paymentEndToEndId: endToEndId, amountCents, returnEndToEndId });
    for (const charge of this.charges.values()) {
      if (charge.endToEndIds.includes(endToEndId)) {
        charge.reversals.push({ endToEndId: returnEndToEndId, amountCents, reason: "refund" });
      }
    }
    return returnEndToEndId;
  }

  /** A signed notice; each call is a new event. */
  notice(providerChargeId: string): PixWebhookRequest {
    return this.signed(JSON.stringify({ eventId: randomUUID(), providerChargeId }));
  }

  /** Signs any body (tests use it for odd ones). */
  signed(body: string, atSeconds: number = Math.floor(Date.now() / 1000)): PixWebhookRequest {
    const rawBody = Buffer.from(body);
    return {
      rawBody,
      headers: {
        [PIX_SIGNATURE_HEADER]: signPixWebhook(this.webhookSecret, rawBody, atSeconds),
      },
    };
  }

  /**
   * Derived from the same money flows that created the liabilities, so a healthy database always
   * covers what the platform owes:
   * - net Pix received: `price_cents - credit_applied_cents` of every load that was paid (`paid`,
   *   `linked`, `tracking` or `closed`), which is the base of its charge after the provider keeps
   *   the inbound fee. Reading the load rather than the charge also survives the retention purge;
   * - minus `amount_cents` of every `paid` withdrawal: the driver gets `amount_cents - fee_cents`
   *   and the provider keeps the payout fee (`fee_cents`).
   * The platform share stays in the provider account, so the balance normally exceeds the debts.
   */
  async balanceCents(): Promise<number> {
    this.balanceReadsCount += 1;
    if (this.balanceFailurePending) {
      this.balanceFailurePending = false;
      throw new PixProviderUnavailableError();
    }
    const database = this.database;
    if (!database) throw new Error("FakePixProvider needs the database to compute its balance");
    const rows = await database.execute<{ balance: string }>(sql`
      select (
        coalesce((
          select sum("price_cents" - "credit_applied_cents")
          from "loads"
          where "status" in ('paid', 'linked', 'tracking', 'closed')
        ), 0)
        - coalesce((
          select sum("amount_cents")
          from "withdrawals"
          where "status" = 'paid'
        ), 0)
      )::bigint as balance
    `);
    const offset = this.balanceOffsetsQueue.shift() ?? this.balanceOffsetCents;
    return Number(rows[0]?.balance ?? 0) + offset;
  }

  /** Tests only: shifts the reported balance (negative values force a shortfall). */
  setBalanceOffsetCents(cents: number): void {
    this.balanceOffsetCents = cents;
  }

  /** Tests only: the next `balanceCents()` calls use these offsets in order. */
  queueBalanceOffsetsCents(offsets: readonly number[]): void {
    this.balanceOffsetsQueue = [...offsets];
  }

  /** Tests only: makes the next `balanceCents()` call fail. */
  failNextBalance(): void {
    this.balanceFailurePending = true;
  }

  /** Tests only: how many times `balanceCents()` was called. */
  get balanceReadCount(): number {
    return this.balanceReadsCount;
  }

  /** Tests only: makes the next `createCharge` fail. */
  failNextCreate(failure: "unavailable" | "rejected"): void {
    this.nextFailure = failure;
  }

  /** Tests only: makes the next `refundPayment` fail with a provider error or a timeout. */
  failNextRefund(failure: "unavailable" | "rejected" | "timeout"): void {
    this.nextRefundFailure = failure;
  }

  /** Tests only: the next `times` calls to `getCharge` fail as a provider outage (0 clears). */
  failGetCharge(times = 1): void {
    this.getChargeFailures = times;
  }

  /** Tests only. */
  chargeFor(txid: string): Readonly<FakePixCharge> | undefined {
    return this.charges.get(txid);
  }

  private byProviderId(providerChargeId: string): FakePixCharge | undefined {
    for (const charge of this.charges.values()) {
      if (charge.providerChargeId === providerChargeId) return charge;
    }
    return undefined;
  }

  private prune(): void {
    const limit = Date.now() - KEEP_AFTER_EXPIRY_MS;
    for (const [txid, charge] of this.charges) {
      if (charge.expiresAt < limit) this.charges.delete(txid);
    }
  }
}
