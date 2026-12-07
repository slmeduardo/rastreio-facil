import { describe, expect, it } from "vitest";
import { grossUpFeeCents } from "./pix-fee.js";

describe("grossUpFeeCents", () => {
  it("is the smallest fee that leaves the base after the provider takes its own", () => {
    const failures: string[] = [];
    for (const basisPoints of [0, 1, 99, 150, 999, 1999]) {
      for (const fixedCents of [0, 1, 49, 99, 1000]) {
        /** Fixed model of the provider's own fee. */
        const net = (total: number) =>
          total - (fixedCents + Math.ceil((total * basisPoints) / 10_000));
        for (let base = 1; base <= 3000; base += 1) {
          const total = base + grossUpFeeCents(base, { fixedCents, basisPoints });
          if (net(total) < base || net(total - 1) >= base) {
            failures.push(`${base} ${fixedCents} ${basisPoints}`);
          }
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it("is zero for a zero base", () => {
    expect(grossUpFeeCents(0, { fixedCents: 99, basisPoints: 99 })).toBe(0);
  });

  it("accepts the limits", () => {
    expect(() => grossUpFeeCents(100, { fixedCents: 1000, basisPoints: 1999 })).not.toThrow();
  });

  it.each<[number, number, number]>([
    [100, 0, 2000],
    [100, 1001, 0],
    [-1, 0, 0],
    [100, -1, 0],
    [100, 0, -1],
    [1.5, 0, 0],
    [100, 1.5, 0],
    [100, 0, 1.5],
  ])("refuses base %s, fixed %s, basis points %s", (base, fixedCents, basisPoints) => {
    expect(() => grossUpFeeCents(base, { fixedCents, basisPoints })).toThrow(RangeError);
  });
});
