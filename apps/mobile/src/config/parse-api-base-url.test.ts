import { parseApiBaseUrl } from "./parse-api-base-url";

const MESSAGE = "EXPO_PUBLIC_API_URL must be an origin like http://localhost:3000";

describe("parseApiBaseUrl", () => {
  it("accepts http://localhost:3000 in dev", () => {
    expect(parseApiBaseUrl("http://localhost:3000", { isDev: true })).toBe("http://localhost:3000");
  });

  it("accepts a LAN IP in dev and https anywhere", () => {
    expect(parseApiBaseUrl("http://192.168.0.10:3000", { isDev: true })).toBe(
      "http://192.168.0.10:3000",
    );
    expect(parseApiBaseUrl("https://api.example.com", { isDev: false })).toBe(
      "https://api.example.com",
    );
    expect(parseApiBaseUrl("https://api.example.com", { isDev: true })).toBe(
      "https://api.example.com",
    );
  });

  it.each<[string, string | undefined]>([
    ["missing", undefined],
    ["empty", ""],
    ["a trailing slash", "http://localhost:3000/"],
    ["a path", "http://localhost:3000/api"],
    ["a query", "http://localhost:3000?x=1"],
    ["not a URL", "localhost:3000"],
    ["garbage", "not a url"],
    ["another scheme", "ftp://example.com"],
  ])("rejects %s", (_label, raw) => {
    expect(() => parseApiBaseUrl(raw, { isDev: true })).toThrow(MESSAGE);
  });

  it("rejects http outside dev (rule 12)", () => {
    expect(() => parseApiBaseUrl("http://localhost:3000", { isDev: false })).toThrow(MESSAGE);
  });
});
