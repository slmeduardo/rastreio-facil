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
      RULES.RESERVE_FUND_CAP_CENTS,
      RULES.RESERVE_PAYOUT_MAX_CENTS,
      RULES.WITHDRAWAL_FEE_CENTS,
    ]) {
      expect(Number.isInteger(cents)).toBe(true);
    }
  });

  it("keeps the reserve fund inside the platform share", () => {
    expect(RULES.RESERVE_FUND_CENTS_PER_LOAD).toBe(80);
    expect(RULES.RESERVE_FUND_CENTS_PER_LOAD).toBeLessThanOrEqual(RULES.PLATFORM_SHARE_CENTS);
  });

  it("keeps the money rules from part 27 (sections 4.4, 4.5 and 8; ADR 0038)", () => {
    expect(RULES.WITHDRAWAL_FEE_CENTS).toBe(0);
    expect(RULES.RESERVE_FUND_CAP_CENTS).toBe(200000);
    expect(RULES.REWARD_REVIEW_HOURS).toBe(168);
  });

  it("keeps the money request rules from part 28", () => {
    expect(RULES.RESERVE_PAYOUT_MAX_CENTS).toBe(10000);
    expect(RULES.MONEY_REQUEST_SINGLE_ADMIN_WAIT_HOURS).toBe(24);
    expect(RULES.MONEY_REQUEST_EXPIRY_DAYS).toBe(7);
    expect(RULES.OUTCOME_CORRECTION_MAX_DAYS).toBe(90);
    expect(RULES.MONEY_REQUEST_DRIVER_MESSAGE_MAX_LENGTH).toBe(300);
  });

  it("keeps the fraud thresholds from part 09 (section 11)", () => {
    expect(RULES.FRAUD_FAST_RECEIPT_MINUTES).toBe(10);
    expect(RULES.FRAUD_SHORT_TRIP_PERCENT).toBe(20);
    expect(RULES.FRAUD_MOCKED_POINTS_PERCENT).toBe(20);
    expect(RULES.FRAUD_REPEATED_PAIR_LOADS).toBe(5);
    expect(RULES.FRAUD_REPEATED_PAIR_DAYS).toBe(30);
    expect(RULES.FRAUD_RELEASES).toBe(3);
    expect(RULES.FRAUD_RELEASES_DAYS).toBe(7);
  });
});
