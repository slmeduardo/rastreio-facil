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
    ]) {
      expect(Number.isInteger(cents)).toBe(true);
    }
  });
});
