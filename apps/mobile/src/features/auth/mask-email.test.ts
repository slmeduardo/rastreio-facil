import { maskEmail } from "./mask-email";

describe("maskEmail", () => {
  it.each([
    ["ana@example.com", "a…@example.com"],
    ["a@x.co", "a…@x.co"],
    ["sem-arroba", "…"],
  ])("%s → %s", (email, expected) => {
    expect(maskEmail(email)).toBe(expected);
  });
});
