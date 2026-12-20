import { describe, expect, it } from "vitest";
import { driverFirstName } from "./driver-first-name.js";

describe("driverFirstName (ADR 0029)", () => {
  it("takes the first name word, skipping titles and invalid words", () => {
    expect(driverFirstName("Ana Maria Souza")).toBe("Ana");
    expect(driverFirstName("Sr. João Silva")).toBe("João");
    expect(driverFirstName("ana@example.com Souza")).toBe("Souza");
    expect(driverFirstName("123.456.789-09")).toBeNull();
    expect(driverFirstName("  ")).toBeNull();
    expect(driverFirstName("D'Ávila Costa")).toBe("D'Ávila");
  });

  it("skips titles with or without a dot, case-insensitively", () => {
    expect(driverFirstName("DR Maria Silva")).toBe("Maria");
    expect(driverFirstName("dra. Ana Costa")).toBe("Ana");
    expect(driverFirstName("Srta. Bia")).toBe("Bia");
    expect(driverFirstName("sra Joana")).toBe("Joana");
    expect(driverFirstName(null)).toBeNull();
  });
});
