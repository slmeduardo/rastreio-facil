import {
  formatCountdown,
  formatRetryAfter,
  parseRetryAfter,
  RETRY_AFTER_MAX_SECONDS,
} from "./retry-after";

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

describe("parseRetryAfter cap (24 h)", () => {
  it("caps a huge number of seconds", () => {
    expect(parseRetryAfter("9".repeat(400), NOW)).toBe(RETRY_AFTER_MAX_SECONDS);
    expect(RETRY_AFTER_MAX_SECONDS).toBe(86_400);
  });

  it("caps an HTTP date 2 days ahead", () => {
    expect(parseRetryAfter("Mon, 07 Dec 2026 12:00:00 GMT", NOW)).toBe(86_400);
  });
});

describe("formatRetryAfter", () => {
  it.each<[number | null, string]>([
    [null, "daqui a pouco"],
    [0, "em 1 minuto"],
    [10, "em 1 minuto"],
    [60, "em 1 minuto"],
    [61, "em 2 minutos"],
    [720, "em 12 minutos"],
    [3600, "em 1 hora"],
    [3601, "em 2 horas"],
    [7200, "em 2 horas"],
  ])("%p → %p", (seconds, expected) => {
    expect(formatRetryAfter(seconds)).toBe(expected);
  });
});

describe("formatCountdown", () => {
  it.each<[number, string]>([
    [0, "0:00"],
    [5, "0:05"],
    [60, "1:00"],
    [61, "1:01"],
    [292, "4:52"],
    [3600, "60:00"],
  ])("%p → %p", (seconds, expected) => {
    expect(formatCountdown(seconds)).toBe(expected);
  });
});
