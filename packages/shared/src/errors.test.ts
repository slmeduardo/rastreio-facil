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

  it.each(
    API_ERROR_CODES.filter(
      (code) => !["invalid_body", "active_load", "balance_not_acknowledged"].includes(code),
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
