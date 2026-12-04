import { inspect } from "node:util";
import postgres from "postgres";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTestDatabaseUrl, setup } from "./test-database.js";

// No test may open a connection: any call to `postgres` fails loudly.
vi.mock("postgres", () => ({
  default: vi.fn(() => {
    throw new Error("connected");
  }),
}));

const GUARD_MESSAGE =
  "TEST_DATABASE_URL must be postgres://<user>:<password>@<local host>:<port>/rastreio_test";
const DEFAULT_URL = "postgres://rastreio:rastreio@localhost:5432/rastreio_test";
const FAKE_PASSWORD = "fake-s3cret-pw";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("resolveTestDatabaseUrl", () => {
  it("ignores DATABASE_URL and falls back to the default test URL", () => {
    vi.stubEnv("TEST_DATABASE_URL", undefined);
    vi.stubEnv("DATABASE_URL", "postgres://dev:dev@localhost:5432/rastreio");
    expect(resolveTestDatabaseUrl()).toBe(DEFAULT_URL);
  });

  it.each(["localhost", "127.0.0.1", "[::1]"])("accepts the local host %s", (host) => {
    const url = `postgres://x:x@${host}:5433/rastreio_test`;
    expect(resolveTestDatabaseUrl(url)).toBe(url);
  });

  it.each([
    ["an empty URL", ""],
    ["an invalid URL", "not a url"],
    ["a URL without database", "postgres://x:x@localhost:5433"],
    ["the dev database", "postgres://x:x@localhost:5433/rastreio"],
    ["another database", "postgres://x:x@localhost:5433/outro_test"],
    ["a database query parameter", "postgres://x:x@localhost:5433/rastreio_test?database=rastreio"],
    ["a host query parameter", "postgres://x:x@localhost:5433/rastreio_test?host=db.example.com"],
    ["a remote host", "postgres://x:x@db.example.com:5433/rastreio_test"],
    ["an empty host", "postgres:///rastreio_test"],
    ["several hosts", "postgres://x:x@localhost,db.example.com:5433/rastreio_test"],
    ["a host hidden in the fragment", "postgres:/rastreio_test#://db.example.com/rastreio"],
    ["another protocol", "http:localhost/rastreio_test"],
    ["a tab plus a fragment", "postgres:/\t/localhost/rastreio_test#://db.example.com/rastreio"],
  ])("rejects %s", (_label, url) => {
    expect(() => resolveTestDatabaseUrl(url)).toThrow(GUARD_MESSAGE);
  });

  it("returns the URL as parsed, not the raw input", () => {
    expect(resolveTestDatabaseUrl("postgres:/\t/localhost/rastreio_test")).toBe(
      "postgres://localhost/rastreio_test",
    );
  });

  it.each([
    ["an invalid port", `postgres://x:${FAKE_PASSWORD}@localhost:99999/rastreio_test`],
    ["the wrong database", `postgres://x:${FAKE_PASSWORD}@localhost:5432/rastreio`],
  ])("never shows the password for %s", (_label, url) => {
    let caught: unknown;
    try {
      resolveTestDatabaseUrl(url);
    } catch (error: unknown) {
      caught = error;
    }
    const shown = inspect(caught, { showHidden: true });
    expect(shown).toContain(GUARD_MESSAGE);
    expect(shown).not.toContain(FAKE_PASSWORD);
  });
});

describe("setup", () => {
  it("checks the URL before creating any client", async () => {
    vi.stubEnv("TEST_DATABASE_URL", "postgres://x:x@localhost:1/rastreio");
    await expect(setup()).rejects.toThrow(GUARD_MESSAGE);
    expect(postgres).not.toHaveBeenCalled();
  });

  it("connects once the URL is allowed", async () => {
    vi.stubEnv("TEST_DATABASE_URL", "postgres://x:x@localhost:1/rastreio_test");
    await expect(setup()).rejects.toThrow("connected");
    expect(postgres).toHaveBeenCalledTimes(1);
  });
});
