import { parseRetryAfter } from "./retry-after";

const NOW = Date.parse("2026-12-05T12:00:00Z");

describe("parseRetryAfter", () => {
  it.each<[string | null, number | null]>([
    ["720", 720],
    ["0", 0],
    [" 1 ", 1],
    ["-1", null],
    ["1.5", null],
    ["abc", null],
    ["", null],
    [null, null],
  ])("%p → %p", (header, expected) => {
    expect(parseRetryAfter(header, NOW)).toBe(expected);
  });

  it("converts an HTTP date with the device clock", () => {
    expect(parseRetryAfter("Sat, 05 Dec 2026 12:12:00 GMT", NOW)).toBe(720);
  });

  it("reads a past HTTP date as 0", () => {
    expect(parseRetryAfter("Sat, 05 Dec 2026 11:00:00 GMT", NOW)).toBe(0);
  });
});
