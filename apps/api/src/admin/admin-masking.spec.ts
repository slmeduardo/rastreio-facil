import { describe, expect, it } from "vitest";
import { maskAdminCpf, maskAdminEmail, maskAdminPixKey } from "./admin-masking.js";

describe("admin masking (part 12)", () => {
  it("masks an email keeping the first two characters and the TLD", () => {
    expect(maskAdminEmail("eduardo@gmail.com")).toBe("ed***@gm***.com");
    expect(maskAdminEmail("Ana.Paula@Example.com.br")).toBe("an***@ex***.br");
  });

  it("masks an invalid or empty email entirely", () => {
    expect(maskAdminEmail("")).toBe("***");
    expect(maskAdminEmail("no-at-sign")).toBe("***");
    expect(maskAdminEmail("@example.com")).toBe("***");
    expect(maskAdminEmail("a@x.com")).toBe("a***@x***.com");
    expect(maskAdminEmail("ana@localhost")).toBe("an***@lo***");
  });

  it("masks a CPF keeping the middle digits", () => {
    expect(maskAdminCpf("12345678901")).toBe("***.456.789-**");
    expect(maskAdminCpf("123.456.789-01")).toBe("***.456.789-**");
  });

  it("masks each Pix key type by its own rule", () => {
    expect(maskAdminPixKey("email", "motorista@example.com")).toBe("mo***@ex***.com");
    expect(maskAdminPixKey("phone", "+5511998765432")).toBe("***5432");
    expect(maskAdminPixKey("cpf", "12345678901")).toBe("***.456.789-**");
    expect(maskAdminPixKey("random", "123e4567-e89b-12d3-a456-4266141740ab")).toBe("***40ab");
  });
});
