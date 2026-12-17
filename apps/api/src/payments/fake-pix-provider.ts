import { randomBytes, randomUUID } from "node:crypto";
import { Logger } from "@nestjs/common";
import { z } from "zod";
import { type Env, FAKE_PIX_REQUIRES_LOCAL_DEV, isLocalDev } from "../config/env.js";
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
  private nextFailure: "unavailable" | "rejected" | undefined;
  /** It signs and verifies itself, so the secret never leaves the process. */
  private readonly webhookSecret = randomBytes(32);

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
  pay(providerChargeId: string): PixWebhookRequest | undefined {
    const charge = this.byProviderId(providerChargeId);
    if (!charge) return undefined;
    charge.paidAt ??= new Date();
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

  /** Tests only: makes the next `createCharge` fail. */
  failNextCreate(failure: "unavailable" | "rejected"): void {
    this.nextFailure = failure;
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
