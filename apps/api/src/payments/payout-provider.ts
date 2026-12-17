import type { PixKeyType } from "@rastreio/shared";
import type { PixProviderName } from "../config/env.js";

export interface PayoutRequest {
  /** The withdrawal id: sending it again never pays twice. */
  payoutId: string;
  /** What the driver receives. */
  amountCents: number;
  pixKeyType: PixKeyType;
  pixKey: string;
  /** The provider must refuse a key that belongs to another CPF (section 4.5). */
  holderCpf: string;
}

/** `rejected`: certainly not paid and never will be. */
export type PayoutResult = "paid" | "rejected";

/**
 * Port to send money by Pix, and its Nest injection token. It throws when the outcome is unknown:
 * the withdrawal then stays `processing` and the same `payoutId` is sent again. Never log a request.
 */
export abstract class PayoutProvider {
  abstract readonly name: PixProviderName;
  /** Taken from the withdrawal, at cost (section 4.1). */
  abstract payoutFeeCents(amountCents: number): number;
  abstract send(request: PayoutRequest): Promise<PayoutResult>;
}
