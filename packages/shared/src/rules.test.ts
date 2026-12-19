import { describe, expect, it } from "vitest";
import { RULES } from "./rules.ts";

describe("RULES", () => {
  it("splits the load price exactly between driver and platform", () => {
    expect(RULES.DRIVER_REWARD_CENTS + RULES.PLATFORM_SHARE_CENTS).toBe(RULES.LOAD_PRICE_CENTS);
  });

  it("keeps money values as integer cents", () => {
    for (const cents of [
      RULES.LOAD_PRICE_CENTS,
      RULES.DRIVER_REWARD_CENTS,
      RULES.PLATFORM_SHARE_CENTS,
      RULES.RESERVE_FUND_CENTS_PER_LOAD,
    ]) {
      expect(Number.isInteger(cents)).toBe(true);
    }
  });

  it("keeps the reserve fund inside the platform share", () => {
    expect(RULES.RESERVE_FUND_CENTS_PER_LOAD).toBe(80);
    expect(RULES.RESERVE_FUND_CENTS_PER_LOAD).toBeLessThanOrEqual(RULES.PLATFORM_SHARE_CENTS);
  });
});
