import { type Env, FAKE_PIX_REQUIRES_LOCAL_DEV, isLocalDev } from "../config/env.js";
import { PayoutProvider, type PayoutRequest, type PayoutResult } from "./payout-provider.js";

const FEE_CENTS = 100;

/** Simulated payouts for local development and tests: no network, no money. */
export class FakePayoutProvider extends PayoutProvider {
  readonly name = "fake";
  private readonly results = new Map<string, PayoutResult>();
  private next: "rejected" | "unavailable" | undefined;

  constructor(options: { nodeEnv: Env["NODE_ENV"]; databaseUrl: string }) {
    super();
    if (!isLocalDev(options.nodeEnv, options.databaseUrl)) {
      throw new Error(FAKE_PIX_REQUIRES_LOCAL_DEV);
    }
  }

  payoutFeeCents(amountCents: number): number {
    return amountCents > 0 ? FEE_CENTS : 0;
  }

  async send({ payoutId }: PayoutRequest): Promise<PayoutResult> {
    const known = this.results.get(payoutId);
    if (known) return known;
    const failure = this.next;
    this.next = undefined;
    if (failure === "unavailable") throw new Error("payout provider unavailable");
    const result = failure ?? "paid";
    this.results.set(payoutId, result);
    return result;
  }

  /** Tests only: makes the next new payout fail. */
  failNext(failure: "rejected" | "unavailable"): void {
    this.next = failure;
  }
}
