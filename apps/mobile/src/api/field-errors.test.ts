import { loginRequestSchema, PASSWORD_MAX_LENGTH } from "@rastreio/shared";
import { loginFieldMessages } from "@/features/auth/login-field-messages";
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
    ).toEqual({ password: "A senha precisa ter de 8 a 128 caracteres." });
  });
});
