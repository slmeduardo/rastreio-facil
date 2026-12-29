import { describe, expect, it } from "vitest";
import { ACCOUNT_DELETION_BLOCKING_STATUSES } from "./auth.ts";
import { API_ERROR_CODES, apiErrorSchema } from "./errors.ts";

describe("apiErrorSchema", () => {
  it("accepts invalid_body with fields", () => {
    expect(apiErrorSchema.safeParse({ code: "invalid_body", fields: ["email"] }).success).toBe(
      true,
    );
  });

  it("accepts too_many_attempts without fields", () => {
    expect(apiErrorSchema.safeParse({ code: "too_many_attempts" }).success).toBe(true);
  });

  it("accepts invalid_token without fields and refuses it with fields", () => {
    expect(apiErrorSchema.safeParse({ code: "invalid_token" }).success).toBe(true);
    expect(apiErrorSchema.safeParse({ code: "invalid_token", fields: ["token"] }).success).toBe(
      false,
    );
  });

  it("accepts closing_amount_mismatch without fields and refuses it with fields", () => {
    expect(apiErrorSchema.safeParse({ code: "closing_amount_mismatch" }).success).toBe(true);
    expect(
      apiErrorSchema.safeParse({ code: "closing_amount_mismatch", amountCents: 300 }).success,
    ).toBe(false);
  });

  it("accepts wallet_balance with available balance and null releasesAt", () => {
    expect(
      apiErrorSchema.safeParse({
        code: "wallet_balance",
        availableCents: 300,
        pendingCents: 0,
        releasesAt: null,
      }).success,
    ).toBe(true);
  });

  it("accepts wallet_balance with pending balance and releasesAt", () => {
    expect(
      apiErrorSchema.safeParse({
        code: "wallet_balance",
        availableCents: 0,
        pendingCents: 700,
        releasesAt: "2027-01-05T10:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it.each<[string, unknown]>([
    [
      "wallet_balance without availableCents",
      { code: "wallet_balance", pendingCents: 0, releasesAt: null },
    ],
    [
      "wallet_balance without pendingCents",
      { code: "wallet_balance", availableCents: 0, releasesAt: null },
    ],
    [
      "wallet_balance without releasesAt",
      { code: "wallet_balance", availableCents: 0, pendingCents: 0 },
    ],
    [
      "wallet_balance with negative availableCents",
      { code: "wallet_balance", availableCents: -1, pendingCents: 0, releasesAt: null },
    ],
    [
      "wallet_balance with an extra property",
      {
        code: "wallet_balance",
        availableCents: 300,
        pendingCents: 0,
        releasesAt: null,
        balanceCents: 300,
      },
    ],
  ])("rejects %s", (_label, body) => {
    expect(apiErrorSchema.safeParse(body).success).toBe(false);
  });

  it.each([
    "money_request_not_pending",
    "money_request_self_approval",
    "money_request_too_early",
    "money_request_invalid_target",
    "money_request_duplicate",
    "provider_unavailable",
  ] as const)("accepts the part 28 code %s without fields", (code) => {
    expect(apiErrorSchema.safeParse({ code }).success).toBe(true);
    expect(apiErrorSchema.safeParse({ code, extra: true }).success).toBe(false);
  });

  it.each(
    API_ERROR_CODES.filter(
      (code) =>
        !["invalid_body", "active_load", "balance_not_acknowledged", "wallet_balance"].includes(
          code,
        ),
    ),
  )("accepts %s without fields", (code) => {
    expect(apiErrorSchema.safeParse({ code }).success).toBe(true);
  });

  it.each(ACCOUNT_DELETION_BLOCKING_STATUSES)(
    "accepts active_load with loadStatus %s",
    (status) => {
      expect(apiErrorSchema.safeParse({ code: "active_load", loadStatus: status }).success).toBe(
        true,
      );
    },
  );

  it.each<[string, unknown]>([
    ["active_load without loadStatus", { code: "active_load" }],
    [
      "active_load with a status that does not block",
      { code: "active_load", loadStatus: "closed" },
    ],
    [
      "active_load with an extra property",
      { code: "active_load", loadStatus: "paid", loadId: "00000000-0000-4000-8000-000000000001" },
    ],
    ["active_load with fields", { code: "active_load", loadStatus: "paid", fields: [] }],
    ["invalid_body without fields", { code: "invalid_body" }],
    ["unauthorized with fields", { code: "unauthorized", fields: [] }],
    ["too_many_attempts with fields", { code: "too_many_attempts", fields: [] }],
    ["an extra property", { code: "not_found", message: "Not Found" }],
    ["an unknown code", { code: "teapot" }],
    ["the default Nest body", { statusCode: 404, message: "Not Found", error: "Not Found" }],
  ])("rejects %s", (_label, body) => {
    expect(apiErrorSchema.safeParse(body).success).toBe(false);
  });
});
