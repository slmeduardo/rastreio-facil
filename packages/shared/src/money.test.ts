import { describe, expect, it } from "vitest";
import { formatCents } from "./money.ts";

// Intl uses a non-breaking space between "R$" and the number.
const normalize = (value: string) => value.replace(/ /g, " ");

describe("formatCents", () => {
  it("formats cents as BRL", () => {
    expect(normalize(formatCents(700))).toBe("R$ 7,00");
    expect(normalize(formatCents(150_000))).toBe("R$ 1.500,00");
  });
});
