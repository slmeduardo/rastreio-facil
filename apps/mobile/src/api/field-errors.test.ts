import { loginRequestSchema, PASSWORD_MAX_LENGTH, signupRequestSchema } from "@rastreio/shared";
import { loginFieldMessages } from "@/features/auth/login-field-messages";
import { signupFieldMessages } from "@/features/auth/signup-field-messages";
import {
  type FieldIssue,
  type FieldMessages,
  fieldErrorsFrom,
  fieldErrorsFromApi,
  withoutField,
} from "./field-errors";

const testMessages: FieldMessages<"a" | "b"> = {
  a: (issue) => (issue === null ? "a from the API" : `a: ${issue.code}`),
  b: (issue) => (issue === null ? "b from the API" : `b: ${issue.code}`),
};

describe("fieldErrorsFrom (mechanism)", () => {
  it("keeps the first issue of each field and ignores unknown paths", () => {
    const issues: FieldIssue[] = [
      { path: ["a"], code: "first" },
      { path: ["a"], code: "second" },
      { path: ["x"], code: "unknown" },
      { path: [], code: "root" },
      { path: ["b", 0], code: "nested" },
    ];
    expect(fieldErrorsFrom(issues, testMessages)).toEqual({ a: "a: first", b: "b: nested" });
  });

  it("does not read inherited keys as fields", () => {
    expect(fieldErrorsFrom([{ path: ["toString"], code: "x" }], testMessages)).toEqual({});
  });
});

describe("fieldErrorsFromApi", () => {
  it("gives each known field its API text and ignores the others", () => {
    expect(fieldErrorsFromApi(["a", "x"], testMessages)).toEqual({ a: "a from the API" });
  });

  it("uses the login texts", () => {
    expect(fieldErrorsFromApi(["email", "password"], loginFieldMessages)).toEqual({
      email: "Digite um e-mail válido.",
      password: "Confira a senha.",
    });
  });
});

describe("withoutField", () => {
  it("removes only the field asked and keeps the input as it was", () => {
    const errors = { a: "a text", b: "b text" };
    expect(withoutField(errors, "a")).toEqual({ b: "b text" });
    expect(withoutField(errors, "b")).toEqual({ a: "a text" });
    expect(errors).toEqual({ a: "a text", b: "b text" });
  });
});

describe("loginFieldMessages with real loginRequestSchema issues", () => {
  function errorsFor(input: { email: string; password: string }) {
    const parsed = loginRequestSchema.safeParse(input);
    if (parsed.success) {
      throw new Error("expected a failure");
    }
    return fieldErrorsFrom(parsed.error.issues, loginFieldMessages);
  }

  it.each([
    ["empty", ""],
    ["invalid", "ana"],
    ["with a space", "ana @example.com"],
  ])("email %s → Digite um e-mail válido.", (_label, email) => {
    expect(errorsFor({ email, password: "secret-1" })).toEqual({
      email: "Digite um e-mail válido.",
    });
  });

  it("empty password → Digite a senha.", () => {
    expect(errorsFor({ email: "ana@example.com", password: "" })).toEqual({
      password: "Digite a senha.",
    });
  });

  it("password of 129 characters → the length text", () => {
    expect(
      errorsFor({ email: "ana@example.com", password: "x".repeat(PASSWORD_MAX_LENGTH + 1) }),
    ).toEqual({ password: "A senha precisa ter de 10 a 128 caracteres." });
  });
});

describe("signupFieldMessages with real signupRequestSchema issues (plan 0011, decision 7)", () => {
  const valid = {
    name: "Ana",
    email: "ana@example.com",
    password: "segredo-123",
    role: "driver",
    acceptedTermsVersion: "draft",
  };

  function errorsFor(input: Record<string, unknown>) {
    const parsed = signupRequestSchema.safeParse(input);
    if (parsed.success) {
      throw new Error("expected a failure");
    }
    return fieldErrorsFrom(parsed.error.issues, signupFieldMessages);
  }

  it("email, password, role and terms empty → their four texts", () => {
    expect(
      errorsFor({
        name: "Ana",
        email: "",
        password: "",
        role: undefined,
        acceptedTermsVersion: "",
      }),
    ).toEqual({
      email: "Digite um e-mail válido.",
      password: "A senha precisa ter pelo menos 10 caracteres.",
      role: "Escolha o tipo de conta.",
      acceptedTermsVersion: "Para criar a conta, aceite os termos.",
    });
  });

  it("password of 9 → the minimum; of 129 → the maximum", () => {
    expect(errorsFor({ ...valid, password: "x".repeat(9) })).toEqual({
      password: "A senha precisa ter pelo menos 10 caracteres.",
    });
    expect(errorsFor({ ...valid, password: "x".repeat(PASSWORD_MAX_LENGTH + 1) })).toEqual({
      password: "A senha pode ter no máximo 128 caracteres.",
    });
  });

  it("an unknown role and an empty version → their texts", () => {
    expect(errorsFor({ ...valid, role: "admin" })).toEqual({ role: "Escolha o tipo de conta." });
    expect(errorsFor({ ...valid, acceptedTermsVersion: "" })).toEqual({
      acceptedTermsVersion: "Para criar a conta, aceite os termos.",
    });
  });

  it("fields of a 400 invalid_body → the API texts", () => {
    expect(fieldErrorsFromApi(["password", "role"], signupFieldMessages)).toEqual({
      password: "Confira a senha.",
      role: "Escolha o tipo de conta.",
    });
  });
});
