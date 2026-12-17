import { describe, expect, it } from "vitest";
import { API_ERROR_CODES, apiErrorSchema } from "./errors.ts";

describe("apiErrorSchema", () => {
  it("accepts invalid_body with fields", () => {
    expect(apiErrorSchema.safeParse({ code: "invalid_body", fields: ["email"] }).success).toBe(
      true,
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
    ["an extra property", { code: "not_found", message: "Not Found" }],
    ["an unknown code", { code: "teapot" }],
    ["the default Nest body", { statusCode: 404, message: "Not Found", error: "Not Found" }],
  ])("rejects %s", (_label, body) => {
    expect(apiErrorSchema.safeParse(body).success).toBe(false);
  });
});
