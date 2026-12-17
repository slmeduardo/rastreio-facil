import { Logger } from "@nestjs/common";
import { type Env, FAKE_PIX_REQUIRES_LOCAL_DEV, isLocalDev } from "../config/env.js";
import { PixProviderRejectedError, PixProviderUnavailableError } from "./pix-errors.js";
import { grossUpFeeCents, type PixFeeSchedule } from "./pix-fee.js";
import { type PixChargeRequest, PixProvider, type PixProviderCharge } from "./pix-provider.js";
import { PIX_TXID_PATTERN } from "./pix-txid.js";

const FEE: PixFeeSchedule = { fixedCents: 0, basisPoints: 99 };
const KEEP_AFTER_EXPIRY_MS = 60 * 60 * 1000;

export interface FakePixCharge extends PixProviderCharge {
  totalCents: number;
  expiresAt: number;
  cancelled: boolean;
}

/** Simulated provider for local development and tests: no network, no money. */
export class FakePixProvider extends PixProvider {
  readonly name = "fake";
  private readonly charges = new Map<string, FakePixCharge>();
  private nextFailure: "unavailable" | "rejected" | undefined;

  constructor(options: { nodeEnv: Env["NODE_ENV"]; databaseUrl: string }) {
    super();
    if (!isLocalDev(options.nodeEnv, options.databaseUrl)) {
      throw new Error(FAKE_PIX_REQUIRES_LOCAL_DEV);
    }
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
      };
      this.charges.set(txid, charge);
    } else if (charge.totalCents !== totalCents) {
      throw new PixProviderRejectedError();
    }
    return { providerChargeId: charge.providerChargeId, copyPasteCode: charge.copyPasteCode };
  }

  async cancelCharge(providerChargeId: string): Promise<void> {
    for (const charge of this.charges.values()) {
      if (charge.providerChargeId === providerChargeId) charge.cancelled = true;
    }
  }

  /** Tests only: makes the next `createCharge` fail. */
  failNextCreate(failure: "unavailable" | "rejected"): void {
    this.nextFailure = failure;
  }

  /** Tests only. */
  chargeFor(txid: string): Readonly<FakePixCharge> | undefined {
    return this.charges.get(txid);
  }

  private prune(): void {
    const limit = Date.now() - KEEP_AFTER_EXPIRY_MS;
    for (const [txid, charge] of this.charges) {
      if (charge.expiresAt < limit) this.charges.delete(txid);
    }
  }
}
