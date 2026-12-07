import { loadQuoteSchema } from "@rastreio/shared";
import { describe, expect, it } from "vitest";
import { quoteLoad } from "./quote-load.js";

const inboundFeeCents = () => 7;

describe("quoteLoad", () => {
  it("charges the price minus the credit, plus the fee", () => {
    const quote = quoteLoad({ priceCents: 700, creditBalanceCents: 200, inboundFeeCents });

    expect(loadQuoteSchema.parse(quote)).toEqual({
      priceCents: 700,
      creditBalanceCents: 200,
      creditAppliedCents: 200,
      pixBaseCents: 500,
      pixFeeCents: 7,
      pixTotalCents: 507,
    });
  });

  it("charges no fee when the credit covers the price", () => {
    const quote = quoteLoad({ priceCents: 700, creditBalanceCents: 900, inboundFeeCents });

    expect(quote).toMatchObject({ creditAppliedCents: 700, pixFeeCents: 0, pixTotalCents: 0 });
  });

  it.each<[number, number]>([
    [0, 0],
    [-1, 0],
    [1.5, 0],
    [700, -1],
    [700, 1.5],
  ])("refuses price %s with balance %s", (priceCents, creditBalanceCents) => {
    expect(() => quoteLoad({ priceCents, creditBalanceCents, inboundFeeCents })).toThrow(
      RangeError,
    );
  });
});
