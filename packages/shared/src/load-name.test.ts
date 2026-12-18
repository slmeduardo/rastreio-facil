import { describe, expect, it } from "vitest";
import { createLoadRequestSchema, loadNameSchema } from "./load.ts";
import { RULES } from "./rules.ts";

const REQUEST = {
  requestId: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
  pickup: { address: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 },
  dropoff: { address: "Porto de Santos", lat: -23.9, lng: -46.3 },
  expectedPixTotalCents: 1515,
};

describe("load name (rule 5.1)", () => {
  it("trims surrounding spaces", () => {
    expect(loadNameSchema.parse("  NF 4821  ")).toBe("NF 4821");
  });

  it("accepts 60 characters and refuses 61", () => {
    expect(loadNameSchema.safeParse("a".repeat(RULES.LOAD_NAME_MAX_LENGTH)).success).toBe(true);
    expect(loadNameSchema.safeParse("a".repeat(RULES.LOAD_NAME_MAX_LENGTH + 1)).success).toBe(
      false,
    );
  });

  it("refuses NUL", () => {
    expect(loadNameSchema.safeParse("NF\u00004821").success).toBe(false);
  });

  it.each(["", "   "])("turns blank %j into undefined in the create request", (name) => {
    const parsed = createLoadRequestSchema.parse({ ...REQUEST, name });
    expect(parsed.name).toBeUndefined();
  });
});
