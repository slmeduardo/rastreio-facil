import { describe, expect, it } from "vitest";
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

  it.each(API_ERROR_CODES.filter((code) => code !== "invalid_body"))(
    "accepts %s without fields",
    (code) => {
      expect(apiErrorSchema.safeParse({ code }).success).toBe(true);
    },
  );

  it.each<[string, unknown]>([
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
