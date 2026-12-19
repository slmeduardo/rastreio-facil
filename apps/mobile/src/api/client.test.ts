import { meResponseSchema } from "@rastreio/shared";
import { createApiClient, type FetchInit, type FetchLike, type FetchResponseLike } from "./client";
import { clockOffsetMs, recordServerTime } from "./server-clock";

const TOKEN = "A".repeat(43);
const OTHER_TOKEN = "B".repeat(43);
const USER = {
  id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
  name: null,
  email: "ana@example.com",
  role: "driver",
  emailVerified: false,
  notifyByEmail: true,
} as const;

function respond(
  status: number,
  body: string,
  headers: Record<string, string> = {},
): FetchResponseLike {
  return {
    status,
    headers: { get: (name) => headers[name] ?? null },
    text: () => Promise.resolve(body),
  };
}

function setup(response: FetchResponseLike | (() => Promise<FetchResponseLike>)) {
  const calls: { url: string; init: FetchInit }[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, init });
    return typeof response === "function" ? response() : Promise.resolve(response);
  };
  const onSessionExpired = jest.fn<undefined, [string]>();
  let token: string | null = TOKEN;
  const client = createApiClient({
    baseUrl: "http://localhost:3000",
    fetch,
    getToken: () => token,
    onSessionExpired,
  });
  return {
    client,
    calls,
    onSessionExpired,
    setToken: (next: string | null) => {
      token = next;
    },
  };
}

const errorBody = (code: string) => JSON.stringify({ code });

describe("createApiClient", () => {
  it("sends Content-Type only with a body, and redirect: error always", async () => {
    const { client, calls } = setup(respond(204, ""));
    await client.request({
      method: "POST",
      path: "/a",
      body: { x: 1 },
      response: null,
      auth: false,
    });
    await client.request({ method: "POST", path: "/b", response: null, auth: false });

    expect(calls[0]?.url).toBe("http://localhost:3000/a");
    expect(calls[0]?.init.headers["Content-Type"]).toBe("application/json");
    expect(calls[0]?.init.body).toBe('{"x":1}');
    expect(calls[1]?.init.headers).toEqual({});
    expect(calls[1]?.init.body).toBeUndefined();
    expect(calls.map((call) => call.init.redirect)).toEqual(["error", "error"]);
  });

  it("sends Authorization only with auth: the current token, or the one given", async () => {
    const { client, calls, setToken } = setup(respond(204, ""));
    await client.request({ method: "GET", path: "/x", response: null, auth: false });
    await client.request({ method: "GET", path: "/x", response: null, auth: true });
    await client.request({
      method: "GET",
      path: "/x",
      response: null,
      auth: { token: OTHER_TOKEN },
    });
    setToken(null);
    await client.request({ method: "GET", path: "/x", response: null, auth: true });

    expect(calls.map((call) => call.init.headers.Authorization)).toEqual([
      undefined,
      `Bearer ${TOKEN}`,
      `Bearer ${OTHER_TOKEN}`,
      undefined,
    ]);
  });

  it("sends x-admin-session without Authorization and reports a 401 to the admin expiry callback", async () => {
    const calls: { url: string; init: FetchInit }[] = [];
    const onSessionExpired = jest.fn<undefined, [string]>();
    const onAdminSessionExpired = jest.fn<undefined, [string]>();
    const client = createApiClient({
      baseUrl: "http://localhost:3000",
      fetch: (_url, init) => {
        calls.push({ url: _url, init });
        return Promise.resolve(respond(401, errorBody("unauthorized")));
      },
      getToken: () => TOKEN,
      onSessionExpired,
      onAdminSessionExpired,
    });
    const result = await client.request({
      method: "GET",
      path: "/admin/users",
      response: null,
      auth: false,
      adminToken: OTHER_TOKEN,
    });

    expect(calls[0]?.init.headers).toEqual({ "x-admin-session": OTHER_TOKEN });
    expect(onAdminSessionExpired).toHaveBeenCalledWith(OTHER_TOKEN);
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(result).toEqual({
      ok: false,
      error: {
        kind: "api",
        status: 401,
        error: { code: "unauthorized" },
        retryAfterSeconds: null,
      },
    });
  });

  it("validates a success with the schema", async () => {
    const { client } = setup(respond(200, JSON.stringify({ user: USER })));
    const result = await client.request({
      method: "GET",
      path: "/auth/me",
      response: meResponseSchema,
      auth: true,
    });
    expect(result).toEqual({ ok: true, data: { user: USER } });
  });

  it("does not parse a body when response is null", async () => {
    const parse = jest.spyOn(JSON, "parse");
    const { client } = setup(respond(202, "not json"));
    const result = await client.request({
      method: "POST",
      path: "/x",
      response: null,
      auth: false,
    });
    expect(result).toEqual({ ok: true, data: undefined });
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });

  it.each([
    ["HTML instead of JSON", "<html>proxy</html>"],
    ["JSON outside the schema", JSON.stringify({ user: { id: 1 } })],
  ])("returns unexpected for %s", async (_label, body) => {
    const { client } = setup(respond(200, body));
    const result = await client.request({
      method: "GET",
      path: "/auth/me",
      response: meResponseSchema,
      auth: true,
    });
    expect(result).toEqual({ ok: false, error: { kind: "unexpected", status: 200 } });
  });

  it.each([
    ["an extra field", JSON.stringify({ code: "forbidden", detail: "x" })],
    ["an unknown code", errorBody("teapot")],
    ["HTML", "<html>502</html>"],
  ])("returns unexpected for an error with %s", async (_label, body) => {
    const { client } = setup(respond(502, body));
    const result = await client.request({ method: "GET", path: "/x", response: null, auth: false });
    expect(result).toEqual({ ok: false, error: { kind: "unexpected", status: 502 } });
  });

  it("returns network when fetch rejects (redirect included)", async () => {
    const { client } = setup(() => Promise.reject(new TypeError("redirect not allowed")));
    const result = await client.request({ method: "GET", path: "/x", response: null, auth: false });
    expect(result).toEqual({ ok: false, error: { kind: "network" } });
  });

  it("aborts after 15 s and returns network", async () => {
    jest.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const fetch: FetchLike = (_url, init) => {
        signal = init.signal;
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      };
      const client = createApiClient({
        baseUrl: "http://localhost:3000",
        fetch,
        getToken: () => null,
        onSessionExpired: () => {},
      });
      const pending = client.request({ method: "GET", path: "/x", response: null, auth: false });
      jest.advanceTimersByTime(14_999);
      expect(signal?.aborted).toBe(false);
      jest.advanceTimersByTime(1);
      await expect(pending).resolves.toEqual({ ok: false, error: { kind: "network" } });
      expect(signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  describe("signal (account scope)", () => {
    it("already aborted → network, and fetch is never called", async () => {
      const { client, calls } = setup(respond(204, ""));
      const scope = new AbortController();
      scope.abort();
      const result = await client.request({
        method: "POST",
        path: "/x",
        response: null,
        auth: { token: TOKEN },
        signal: scope.signal,
      });
      expect(result).toEqual({ ok: false, error: { kind: "network" } });
      expect(calls).toHaveLength(0);
    });

    it("aborted during the request → the fetch signal is aborted and network", async () => {
      let fetchSignal: AbortSignal | undefined;
      const scope = new AbortController();
      const fetch: FetchLike = (_url, init) => {
        fetchSignal = init.signal;
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      };
      const scoped = createApiClient({
        baseUrl: "http://localhost:3000",
        fetch,
        getToken: () => TOKEN,
        onSessionExpired: () => {},
      });
      const pending = scoped.request({
        method: "GET",
        path: "/x",
        response: null,
        auth: { token: TOKEN },
        signal: scope.signal,
      });
      expect(fetchSignal?.aborted).toBe(false);
      scope.abort();
      await expect(pending).resolves.toEqual({ ok: false, error: { kind: "network" } });
      expect(fetchSignal?.aborted).toBe(true);
    });

    it("an answer that arrives after the abort is dropped (a 401 of it ends nothing)", async () => {
      let answer: ((response: FetchResponseLike) => void) | undefined;
      const { client, onSessionExpired } = setup(
        () =>
          new Promise<FetchResponseLike>((resolve) => {
            answer = resolve;
          }),
      );
      const scope = new AbortController();
      const pending = client.request({
        method: "GET",
        path: "/x",
        response: null,
        auth: { token: TOKEN },
        signal: scope.signal,
      });
      scope.abort();
      answer?.(respond(401, errorBody("unauthorized")));
      await expect(pending).resolves.toEqual({ ok: false, error: { kind: "network" } });
      expect(onSessionExpired).not.toHaveBeenCalled();
    });

    it("without a signal → as before", async () => {
      const { client } = setup(respond(200, JSON.stringify({ user: USER })));
      await expect(
        client.request({ method: "GET", path: "/me", response: meResponseSchema, auth: true }),
      ).resolves.toEqual({ ok: true, data: { user: USER } });
    });

    it("an unaborted signal keeps no listener after the answer", async () => {
      const { client } = setup(respond(204, ""));
      const scope = new AbortController();
      const remove = jest.spyOn(scope.signal, "removeEventListener");
      await client.request({
        method: "GET",
        path: "/x",
        response: null,
        auth: true,
        signal: scope.signal,
      });
      expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
    });
  });

  describe("rule 11: Retry-After, no automatic retry", () => {
    it.each<[number, string, Record<string, string>, number | null]>([
      [429, "too_many_attempts", { "Retry-After": "720" }, 720],
      [429, "too_many_attempts", {}, null],
      [503, "service_unavailable", { "Retry-After": "1" }, 1],
    ])("%i %s %p → %p, fetched once", async (status, code, headers, seconds) => {
      const { client, calls } = setup(respond(status, errorBody(code), headers));
      const result = await client.request({
        method: "POST",
        path: "/auth/login",
        body: {},
        response: null,
        auth: false,
      });
      expect(result).toEqual({
        ok: false,
        error: { kind: "api", status, error: { code }, retryAfterSeconds: seconds },
      });
      expect(calls).toHaveLength(1);
    });
  });

  describe("401 ends only the session that sent it", () => {
    it("calls onSessionExpired once with the token sent", async () => {
      const { client, onSessionExpired } = setup(respond(401, errorBody("unauthorized")));
      await client.request({ method: "GET", path: "/auth/me", response: null, auth: true });
      expect(onSessionExpired).toHaveBeenCalledTimes(1);
      expect(onSessionExpired).toHaveBeenCalledWith(TOKEN);
    });

    it("ignores invalid_credentials without a token", async () => {
      const { client, onSessionExpired } = setup(respond(401, errorBody("invalid_credentials")));
      await client.request({
        method: "POST",
        path: "/auth/login",
        body: {},
        response: null,
        auth: false,
      });
      expect(onSessionExpired).not.toHaveBeenCalled();
    });

    it('ignores a 401 with sessionExpiry: "return"', async () => {
      const { client, onSessionExpired } = setup(respond(401, errorBody("unauthorized")));
      await client.request({
        method: "POST",
        path: "/auth/logout",
        response: null,
        auth: { token: TOKEN },
        sessionExpiry: "return",
      });
      expect(onSessionExpired).not.toHaveBeenCalled();
    });

    it("ignores a 403", async () => {
      const { client, onSessionExpired } = setup(respond(403, errorBody("forbidden")));
      const result = await client.request({
        method: "GET",
        path: "/x",
        response: null,
        auth: true,
      });
      expect(onSessionExpired).not.toHaveBeenCalled();
      expect(result.ok).toBe(false);
    });
  });

  it("AC-17.5 sends the device headers on every request, with or without auth", async () => {
    const calls: { url: string; init: FetchInit }[] = [];
    const deviceHeaderValues = {
      "x-installation-id": "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e",
      "x-app-platform": "web",
      "x-app-version": "1.2.3",
      "x-os-version": "17.4",
    };
    const getDeviceHeaders = jest.fn(async () => deviceHeaderValues);
    const client = createApiClient({
      baseUrl: "http://localhost:3000",
      fetch: (url, init) => {
        calls.push({ url, init });
        return Promise.resolve(respond(204, ""));
      },
      getToken: () => TOKEN,
      onSessionExpired: jest.fn(),
      getDeviceHeaders,
    });
    await client.request({ method: "POST", path: "/auth/login", response: null, auth: false });
    await client.request({ method: "GET", path: "/auth/me", response: null, auth: true });

    expect(calls[0]?.init.headers).toMatchObject(deviceHeaderValues);
    expect(calls[0]?.init.headers.Authorization).toBeUndefined();
    expect(calls[1]?.init.headers).toMatchObject(deviceHeaderValues);
    expect(calls[1]?.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(getDeviceHeaders).toHaveBeenCalledTimes(2);
  });

  it("AC-17.5 aborts after awaiting device headers without calling fetch", async () => {
    const calls: { url: string; init: FetchInit }[] = [];
    let release: (() => void) | undefined;
    const getDeviceHeaders = jest.fn(
      () =>
        new Promise<Record<string, string>>((resolve) => {
          release = () =>
            resolve({
              "x-installation-id": "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e",
              "x-app-platform": "web",
              "x-app-version": "1.2.3",
              "x-os-version": "17.4",
            });
        }),
    );
    const client = createApiClient({
      baseUrl: "http://localhost:3000",
      fetch: (url, init) => {
        calls.push({ url, init });
        return Promise.resolve(respond(204, ""));
      },
      getToken: () => TOKEN,
      onSessionExpired: jest.fn(),
      getDeviceHeaders,
    });
    const scope = new AbortController();
    const pending = client.request({
      method: "GET",
      path: "/auth/me",
      response: null,
      auth: true,
      signal: scope.signal,
    });
    await Promise.resolve();
    scope.abort();
    release?.();

    await expect(pending).resolves.toEqual({ ok: false, error: { kind: "network" } });
    expect(getDeviceHeaders).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });

  it("AC-21.2 records x-server-time on success and error responses", async () => {
    recordServerTime(Date.now(), Date.now(), Date.now());
    let nowMs = Date.now();
    let call = 0;
    const withServerTime = (
      status: number,
      body: string,
      serverTime: string,
    ): FetchResponseLike => ({
      status,
      headers: {
        get: (name) => (name.toLowerCase() === "x-server-time" ? serverTime : null),
      },
      text: () => Promise.resolve(body),
    });
    const client = createApiClient({
      baseUrl: "http://localhost:3000",
      fetch: () => {
        const sentAt = nowMs;
        call += 1;
        if (call === 1) {
          nowMs = sentAt + 20;
          return Promise.resolve(withServerTime(204, "", String(sentAt + 10 + 600_000)));
        }
        nowMs = sentAt + 10;
        return Promise.resolve(
          withServerTime(500, errorBody("internal_error"), String(sentAt + 5 - 300_000)),
        );
      },
      getToken: () => null,
      onSessionExpired: () => {},
      now: () => nowMs,
    });

    await client.request({ method: "POST", path: "/a", response: null, auth: false });
    expect(clockOffsetMs()).toBe(600_000);
    const failed = await client.request({ method: "GET", path: "/b", response: null, auth: false });
    expect(failed.ok).toBe(false);
    expect(clockOffsetMs()).toBe(-300_000);
    recordServerTime(Date.now(), Date.now(), Date.now());
  });

  it("never logs (rules 2.6 and 13)", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((method) =>
      jest.spyOn(console, method).mockImplementation(() => {}),
    );
    const responses = [
      respond(200, JSON.stringify({ user: USER })),
      respond(400, JSON.stringify({ code: "invalid_body", fields: ["email"] })),
      respond(500, "<html>"),
    ];
    for (const response of responses) {
      const { client } = setup(response);
      await client.request({
        method: "POST",
        path: "/x",
        body: { email: USER.email, password: "secret" },
        response: meResponseSchema,
        auth: true,
      });
    }
    const { client } = setup(() => Promise.reject(new Error("offline")));
    await client.request({ method: "GET", path: "/x", response: null, auth: true });
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});
