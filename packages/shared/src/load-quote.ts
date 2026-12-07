import { z } from "zod";

const cents = z.int().nonnegative();

/** Price of a new load as the API computes it; the app only displays it. */
export const loadQuoteSchema = z.strictObject({
  priceCents: cents,
  creditBalanceCents: cents,
  creditAppliedCents: cents,
  pixBaseCents: cents,
  pixFeeCents: cents,
  pixTotalCents: cents,
});

export type LoadQuote = z.infer<typeof loadQuoteSchema>;
