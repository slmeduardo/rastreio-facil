import type { PixProviderName } from "../config/env.js";

/** Description of every charge; each adapter sends it, so callers cannot put personal data in it. */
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
}
