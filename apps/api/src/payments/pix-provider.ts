import type { PixProviderName } from "../config/env.js";

/**
 * Description of every charge; each adapter sends it, so callers cannot put personal data in it.
 * @public The simulated provider does not send it; the real one will.
 */
export const PIX_CHARGE_DESCRIPTION = "Rastreio Fácil - carga";

export interface PixChargeRequest {
  txid: string;
  totalCents: number;
  /** Computed by the database, so the API clock does not decide when a charge expires. */
  expiresInSeconds: number;
}

export interface PixProviderCharge {
  providerChargeId: string;
  copyPasteCode: string;
}

export interface PixWebhookRequest {
  /** The exact bytes received. Never logged or stored. */
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
}

/** A notice that something happened to a charge; the state comes from `getCharge`. */
export interface PixWebhookEvent {
  eventId: string;
  providerChargeId: string;
}

export interface PixReversal {
  /** Of the return, not of the payment. */
  endToEndId: string;
  amountCents: number;
  /** `med`: the special return mechanism of the Central Bank. */
  reason: "med" | "refund";
}

/** Normalized state of a charge. No payer field, so adapters cannot pass payer data on. */
export interface PixChargeState {
  status: "pending" | "paid" | "cancelled";
  totalCents: number;
  paidAt: Date | null;
  /** One per payment received, oldest first; letters and digits only. */
  endToEndIds: string[];
  reversals: PixReversal[];
}

/**
 * Port to the Pix provider, and its Nest injection token. Failures are the errors of pix-errors.ts.
 * Real implementations use `AbortSignal.timeout` of 10 s and never retry.
 */
export abstract class PixProvider {
  abstract readonly name: PixProviderName;

  /** The fee added to `baseCents` for the shipper to pay (rules 2.4 and 4.1). */
  abstract inboundFeeCents(baseCents: number): number;

  /** Idempotent by `txid`. */
  abstract createCharge(request: PixChargeRequest): Promise<PixProviderCharge>;

  /** Best effort and idempotent. */
  abstract cancelCharge(providerChargeId: string): Promise<void>;

  /**
   * Checks the signature before reading anything: `PixWebhookSignatureError` when it fails. Null for
   * a signed notice that is not about a charge.
   */
  abstract verifyWebhook(request: PixWebhookRequest): PixWebhookEvent | null;

  /** Null for a charge the provider does not know. */
  abstract getCharge(providerChargeId: string): Promise<PixChargeState | null>;

  /**
   * Sends part or all of a received payment back and returns the end-to-end id of the return.
   * Idempotent by `refundId`: the same refund always answers the same return id.
   */
  abstract refundPayment(
    endToEndId: string,
    amountCents: number,
    refundId: string,
  ): Promise<string>;

  /**
   * What the provider holds for the platform in cents: money received minus money paid out and the
   * fees it keeps. Used by the cash reconciliation (rule 11) to compare with what the platform owes.
   */
  abstract balanceCents(): Promise<number>;
}
