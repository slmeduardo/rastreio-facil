import { describe, expect, it } from "vitest";
import { loadCodeSchema, normalizeLoadCode } from "./load-code.ts";

describe("load code", () => {
  it("normalizes case, spaces and dashes", () => {
    expect(normalizeLoadCode("abcd-efgh 2345")).toBe("ABCDEFGH2345");
  });

  it("accepts a valid 12-char code", () => {
    expect(loadCodeSchema.safeParse("abcd-efgh-2345").success).toBe(true);
  });

  it("rejects ambiguous characters and wrong length", () => {
    expect(loadCodeSchema.safeParse("ABCDEFGH2340").success).toBe(false); // has 0
    expect(loadCodeSchema.safeParse("ABC").success).toBe(false);
  });
});
