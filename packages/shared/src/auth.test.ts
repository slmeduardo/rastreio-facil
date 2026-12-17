import { describe, expect, it } from "vitest";
import {
  accountDeletionRequestSchema,
  authResponseSchema,
  CURRENT_TERMS_VERSION,
  emailSchema,
  emailTokenSchema,
  emailVerificationConfirmSchema,
  loginRequestSchema,
  OPAQUE_TOKEN_PATTERN,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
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

const TOKEN_CASES: [string, string, boolean][] = [
  ["43 base64url characters", `${"A".repeat(20)}az09-_${"b".repeat(17)}`, true],
  ["42 characters", "a".repeat(42), false],
  ["44 characters", "a".repeat(44), false],
  ["a +", `${"a".repeat(42)}+`, false],
  ["a /", `${"a".repeat(42)}/`, false],
  ["a =", `${"a".repeat(42)}=`, false],
];

describe("emailTokenSchema", () => {
  it.each(TOKEN_CASES)("%s accepted: %s", (_label, token, accepted) => {
    expect(emailTokenSchema.safeParse(token).success).toBe(accepted);
  });
});

describe("authResponseSchema", () => {
  const user = {
    id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
    email: "ana@example.com",
    role: "driver",
    emailVerified: false,
  };

  it.each(TOKEN_CASES)("token with %s accepted: %s", (_label, token, accepted) => {
    expect(authResponseSchema.safeParse({ token, user }).success).toBe(accepted);
  });

  it("uses the same format for session and email tokens", () => {
    expect(OPAQUE_TOKEN_PATTERN.source).toBe("^[A-Za-z0-9_-]{43}$");
  });
});

describe("passwordResetRequestSchema", () => {
  it("normalizes the email like the signup", () => {
    expect(passwordResetRequestSchema.parse({ email: " Ana@Example.COM " })).toEqual({
      email: "ana@example.com",
    });
  });
});

describe("passwordResetConfirmSchema", () => {
  const token = "a".repeat(43);

  it.each([
    [PASSWORD_MIN_LENGTH - 1, false],
    [PASSWORD_MIN_LENGTH, true],
  ])("password of %i characters accepted: %s (signup rules)", (length, accepted) => {
    const body = { token, password: "x".repeat(length) };
    expect(passwordResetConfirmSchema.safeParse(body).success).toBe(accepted);
  });
});

describe("emailVerificationConfirmSchema", () => {
  it.each([
    ["43 base64url characters", "a".repeat(43), true],
    ["42 characters", "a".repeat(42), false],
    ["44 characters", "a".repeat(44), false],
    ["a +", `${"a".repeat(42)}+`, false],
  ])("token of %s accepted: %s", (_label, token, accepted) => {
    expect(emailVerificationConfirmSchema.safeParse({ token }).success).toBe(accepted);
  });
});

describe("accountDeletionRequestSchema", () => {
  it("accepts any password the login accepts, without trimming it", () => {
    expect(accountDeletionRequestSchema.parse({ password: " x " })).toEqual({ password: " x " });
    const longest = "a".repeat(PASSWORD_MAX_LENGTH);
    expect(accountDeletionRequestSchema.safeParse({ password: longest }).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ["no password", {}],
    ["an empty password", { password: "" }],
    ["a password longer than the maximum", { password: "a".repeat(PASSWORD_MAX_LENGTH + 1) }],
    ["a password that is not a string", { password: 12345678 }],
  ])("rejects %s", (_label, body) => {
    expect(accountDeletionRequestSchema.safeParse(body).success).toBe(false);
  });

  it("drops extra fields", () => {
    expect(
      accountDeletionRequestSchema.parse({ password: "secret", email: "ana@example.com" }),
    ).toEqual({ password: "secret" });
  });
});
