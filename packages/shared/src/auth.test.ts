import { describe, expect, it } from "vitest";
import {
  CURRENT_TERMS_VERSION,
  emailSchema,
  loginRequestSchema,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordSchema,
  signupRequestSchema,
  userRoleSchema,
} from "./auth.ts";

describe("emailSchema", () => {
  it("trims and lowercases", () => {
    expect(emailSchema.parse(" Ana@Example.COM ")).toBe("ana@example.com");
  });

  it.each([
    ["no at sign", "ana.example.com"],
    ["no domain", "ana@"],
    ["empty", ""],
    ["an accent", "joão@example.com"],
    ["an accented domain", "ana@exemplo.com.bré"],
    [
      "255 characters",
      `${"a".repeat(61)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(67)}.com`,
    ],
  ])("rejects %s", (_label, email) => {
    expect(emailSchema.safeParse(email).success).toBe(false);
  });

  it("accepts 254 characters", () => {
    const email = `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(67)}.com`;
    expect(email).toHaveLength(254);
    expect(emailSchema.safeParse(email).success).toBe(true);
  });
});

describe("passwordSchema", () => {
  it.each([
    [PASSWORD_MIN_LENGTH - 1, false],
    [PASSWORD_MIN_LENGTH, true],
    [PASSWORD_MAX_LENGTH, true],
    [PASSWORD_MAX_LENGTH + 1, false],
  ])("length %i accepted: %s", (length, accepted) => {
    expect(passwordSchema.safeParse("x".repeat(length)).success).toBe(accepted);
  });

  it("keeps surrounding spaces", () => {
    expect(passwordSchema.parse("  secret pass  ")).toBe("  secret pass  ");
  });
});

describe("loginRequestSchema", () => {
  it("accepts a 1-character password (no signup minimum)", () => {
    expect(loginRequestSchema.safeParse({ email: "ana@example.com", password: "x" }).success).toBe(
      true,
    );
  });

  it("rejects an empty password and one above the maximum", () => {
    for (const password of ["", "x".repeat(PASSWORD_MAX_LENGTH + 1)]) {
      expect(loginRequestSchema.safeParse({ email: "ana@example.com", password }).success).toBe(
        false,
      );
    }
  });
});

describe("userRoleSchema", () => {
  it("has exactly shipper and driver", () => {
    expect(userRoleSchema.options).toEqual(["shipper", "driver"]);
    expect(userRoleSchema.safeParse("admin").success).toBe(false);
  });
});

describe("signupRequestSchema", () => {
  const valid = {
    email: "ana@example.com",
    password: "12345678",
    role: "driver",
    acceptedTermsVersion: CURRENT_TERMS_VERSION,
  };

  it("accepts a valid signup", () => {
    expect(signupRequestSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ["no role", { ...valid, role: undefined }],
    ["an unknown role", { ...valid, role: "admin" }],
    ["no terms version", { ...valid, acceptedTermsVersion: undefined }],
    ["an empty terms version", { ...valid, acceptedTermsVersion: "" }],
    ["a terms version of 33 characters", { ...valid, acceptedTermsVersion: "x".repeat(33) }],
  ])("rejects %s", (_label, body) => {
    expect(signupRequestSchema.safeParse(body).success).toBe(false);
  });
});
