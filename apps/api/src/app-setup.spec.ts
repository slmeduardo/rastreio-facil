import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFastifyAdapter, handleFrameworkError } from "./app-setup.js";
import type { Env } from "./config/env.js";

const FORWARDED = "203.0.113.9";

let close: (() => Promise<void>) | undefined;

afterEach(async () => {
  await close?.();
  close = undefined;
  vi.restoreAllMocks();
});

/** The raw Fastify instance of the adapter, with a route that answers `request.ip`. */
async function ipFor(trustProxy: Env["TRUST_PROXY"], remoteAddress: string): Promise<string> {
  const instance = createFastifyAdapter({
    TRUST_PROXY: trustProxy,
    NODE_ENV: "test",
  }).getInstance();
  close = () => instance.close();
  instance.get("/ip", (request) => ({ ip: request.ip }));
  const res = await instance.inject({
    method: "GET",
    url: "/ip",
    remoteAddress,
    headers: { "x-forwarded-for": FORWARDED },
  });
  const body: unknown = res.json();
  if (typeof body !== "object" || body === null || !("ip" in body)) throw new Error("no ip");
  return String(body.ip);
}

describe("createFastifyAdapter: trustProxy", () => {
  it("reads X-Forwarded-For when the socket is a listed proxy", async () => {
    expect(await ipFor(["127.0.0.1"], "127.0.0.1")).toBe(FORWARDED);
  });

  it("ignores X-Forwarded-For when the socket is not in the list", async () => {
    expect(await ipFor(["127.0.0.1"], "203.0.113.50")).toBe("203.0.113.50");
  });

  it("with false, always answers the socket address", async () => {
    expect(await ipFor(false, "127.0.0.1")).toBe("127.0.0.1");
  });
});

const URL_WITH_EMAIL = "/auth/x?email=ana@example.com&%E0%A4%A";

/** A router error as Fastify builds it: the message carries the URL. */
function routerError(code: string, statusCode: number): Error {
  return Object.assign(new Error(`'${URL_WITH_EMAIL}' is not a valid url component`), {
    code,
    statusCode,
  });
}

/** Runs the handler with a fake reply and returns what it wrote. */
function runFrameworkError(error: unknown) {
  const written: { status?: number; headers?: Record<string, string | number>; body?: string } = {};
  handleFrameworkError(error, undefined, {
    raw: {
      writeHead(status, headers) {
        written.status = status;
        written.headers = headers;
      },
      end(body) {
        written.body = body;
      },
    },
  });
  return written;
}

describe("handleFrameworkError", () => {
  it.each([
    ["FST_ERR_BAD_URL", 400],
    ["FST_ERR_MAX_PARAM_LENGTH", 414],
  ])("answers %s with its status and bad_request, without logging", (code, status) => {
    const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});

    const written = runFrameworkError(routerError(code, status));

    expect(written.status).toBe(status);
    expect(written.headers?.["Content-Type"]).toBe("application/json; charset=utf-8");
    expect(written.headers?.["x-server-time"]).toMatch(/^\d+$/);
    expect(Math.abs(Number(written.headers?.["x-server-time"]) - Date.now())).toBeLessThan(1000);
    expect(JSON.parse(written.body ?? "")).toEqual({ code: "bad_request" });
    expect(written.body).not.toContain("ana@example.com");
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("answers anything else with 500 internal_error, logging no URL", () => {
    const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});

    const written = runFrameworkError(routerError("FST_ERR_ASYNC_CONSTRAINT", 500));

    expect(written.status).toBe(500);
    expect(JSON.parse(written.body ?? "")).toEqual({ code: "internal_error" });
    expect(errorSpy).toHaveBeenCalledOnce();
    const logged = errorSpy.mock.calls.flat().map(String).join("\n");
    expect(logged).toContain("code=FST_ERR_ASYNC_CONSTRAINT");
    expect(logged).not.toContain("ana@example.com");
    expect(logged).not.toContain("%E0");
  });

  it("answers a malformed URL on the adapter's own instance without echoing it", async () => {
    const instance = createFastifyAdapter({
      TRUST_PROXY: false,
      NODE_ENV: "test",
    }).getInstance();
    close = () => instance.close();
    instance.get("/ok", () => ({ ok: true }));

    const res = await instance.inject({ method: "GET", url: "/%E0%A4%A" });

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: "bad_request" });
    expect(res.headers["x-server-time"]).toMatch(/^\d+$/);
  });

  it("answers a too-long route parameter on the adapter's own instance with 414 and x-server-time", async () => {
    const instance = createFastifyAdapter({
      TRUST_PROXY: false,
      NODE_ENV: "test",
    }).getInstance();
    close = () => instance.close();
    instance.get("/loads/:id", () => ({ ok: true }));

    const res = await instance.inject({ method: "GET", url: `/loads/${"a".repeat(200)}` });

    expect(res.statusCode).toBe(414);
    expect(res.json()).toEqual({ code: "bad_request" });
    expect(res.headers["x-server-time"]).toMatch(/^\d+$/);
  });
});
