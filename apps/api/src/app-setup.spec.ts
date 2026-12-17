import { afterEach, describe, expect, it } from "vitest";
import { createFastifyAdapter } from "./app-setup.js";
import type { Env } from "./config/env.js";

const FORWARDED = "203.0.113.9";

let close: (() => Promise<void>) | undefined;

afterEach(async () => {
  await close?.();
  close = undefined;
});

/** The raw Fastify instance of the adapter, with a route that answers `request.ip`. */
async function ipFor(trustProxy: Env["TRUST_PROXY"], remoteAddress: string): Promise<string> {
  const instance = createFastifyAdapter({ TRUST_PROXY: trustProxy }).getInstance();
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
