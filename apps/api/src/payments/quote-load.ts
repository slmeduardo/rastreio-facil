import type { LoadQuote } from "@rastreio/shared";

export interface QuoteLoadInput {
  priceCents: number;
  creditBalanceCents: number;
  /** `PixProvider.inboundFeeCents`; not called when the credit covers the whole price. */
  inboundFeeCents: (baseCents: number) => number;
}

/** Splits the price of a load between credit and Pix (rules 4.2 and 4.3). */
export function quoteLoad(input: QuoteLoadInput): LoadQuote {
  const { priceCents, creditBalanceCents } = input;
  if (!Number.isSafeInteger(priceCents) || priceCents <= 0) {
    throw new RangeError("priceCents must be a positive integer");
  }
  if (!Number.isSafeInteger(creditBalanceCents) || creditBalanceCents < 0) {
    throw new RangeError("creditBalanceCents must be a non-negative integer");
  }
  const creditAppliedCents = Math.min(creditBalanceCents, priceCents);
  const pixBaseCents = priceCents - creditAppliedCents;
  const pixFeeCents = pixBaseCents === 0 ? 0 : input.inboundFeeCents(pixBaseCents);
  return {
    priceCents,
    creditBalanceCents,
    creditAppliedCents,
    pixBaseCents,
    pixFeeCents,
    pixTotalCents: pixBaseCents + pixFeeCents,
  };
}
