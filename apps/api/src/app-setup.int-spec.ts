import { CURRENT_TERMS_VERSION } from "@rastreio/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { THROTTLE_RULES } from "./auth/auth.constants.js";
import { assertDefaultInjectIpUnused } from "./db/test-database.js";
import {
  createUserWithSession,
  emailTokenRows,
  expectApiError,
  inject,
  mailsTo,
  rowsFor,
  throttleRow,
  uniqueEmail,
  uniqueIp,
} from "./test/auth-fixtures.js";
import { createTestApp, type TestApp } from "./test/test-app.js";

/**
 * The HTTP surface configured by app-setup.ts (plan 0007, part 16): CORS from CORS_ORIGINS (the
 * test env lists http://localhost:8081), only `application/json` bodies, the errors of the Fastify
 * router and the security headers (AC-16.3).
 */

const ALLOWED_ORIGIN = "http://localhost:8081";
const PASSWORD = "a strong password";
const HSTS_VALUE = "max-age=31536000; includeSubDomains";

let testApp: TestApp;
let corsOffApp: TestApp;
let productionApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
  corsOffApp = await createTestApp({ env: { CORS_ORIGINS: [] } });
  // Production only for the adapter and ConfigService: HSTS must appear here and nowhere else.
  productionApp = await createTestApp({ env: { NODE_ENV: "production" } });
});

afterAll(async () => {
  try {
    await assertDefaultInjectIpUnused(testApp.db);
  } finally {
    await Promise.all([testApp.app.close(), corsOffApp.app.close(), productionApp.app.close()]);
  }
});

function preflight(app: TestApp, origin?: string) {
  return app.app.inject({
    method: "OPTIONS",
    url: "/auth/login",
    headers: {
      ...(origin === undefined ? {} : { origin }),
      "access-control-request-method": "POST",
      "access-control-request-headers": "content-type",
    },
  });
}

function headerText(value: string | string[] | number | undefined): string {
  return Array.isArray(value) ? value.join(",") : String(value ?? "");
}

describe("CORS with CORS_ORIGINS listed", () => {
  it("accepts the preflight of a listed origin", async () => {
    const res = await preflight(testApp, ALLOWED_ORIGIN);

    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(headerText(res.headers.vary)).toContain("Origin");
    expect(headerText(res.headers["access-control-allow-headers"])).toBe(
      "Authorization, Content-Type, x-admin-session, x-installation-id, x-app-platform, x-app-version, x-os-version",
    );
    expect(res.headers["access-control-max-age"]).toBe("600");
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
  });

  it("gives no allow-origin to an unlisted origin", async () => {
    const res = await preflight(testApp, "https://evil.test");

    expect(res.statusCode).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(res.headers["access-control-allow-credentials"]).toBeUndefined();
    expect(headerText(res.headers.vary)).toContain("Origin");
  });

  it("compares the origin exactly (a trailing slash does not match)", async () => {
    const res = await preflight(testApp, `${ALLOWED_ORIGIN}/`);

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers an OPTIONS without Origin with an empty 204, never text/plain", async () => {
    const res = await preflight(testApp);

    expect(res.statusCode).toBe(204);
    expect(res.body).toBe("");
    expect(res.headers["content-type"]).toBeUndefined();
  });

  it("puts the CORS headers on a 401, exposing Retry-After", async () => {
    const res = await testApp.app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { origin: ALLOWED_ORIGIN },
    });

    expectApiError(res, 401, "unauthorized");
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(headerText(res.headers["access-control-expose-headers"])).toContain("Retry-After");
    expect(headerText(res.headers["access-control-expose-headers"])).toContain("x-server-time");
  });

  // Eleven logins, each paying for a password hash check: 5 s was too tight on CI runners.
  it("puts the CORS headers and a readable Retry-After on a real 429 (rule 11)", {
    timeout: 20_000,
  }, async () => {
    const ip = uniqueIp();
    const email = uniqueEmail();
    const login = () =>
      inject(testApp.app, {
        method: "POST",
        url: "/auth/login",
        headers: { origin: ALLOWED_ORIGIN },
        payload: { email, password: "wrong password" },
        remoteAddress: ip,
      });
    for (let attempt = 0; attempt < THROTTLE_RULES.login_email_ip.limit; attempt++) {
      expectApiError(await login(), 401, "invalid_credentials");
    }

    const res = await login();

    expectApiError(res, 429, "too_many_attempts");
    expect(res.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
    expect(headerText(res.headers["access-control-expose-headers"])).toContain("Retry-After");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });
});

describe("CORS with an empty CORS_ORIGINS", () => {
  it("never enables CORS: no preflight route, no allow-origin", async () => {
    const res = await preflight(corsOffApp, ALLOWED_ORIGIN);

    expectApiError(res, 404, "not_found");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(corsOffApp.routes).not.toContain("OPTIONS *");
  });
});

describe("only application/json bodies (rule 11)", () => {
  it("answers 415 to a urlencoded signup, creating nothing", async () => {
    const ip = uniqueIp();
    const email = uniqueEmail();
    const form = new URLSearchParams({
      name: "Ricardo",
      email,
      password: PASSWORD,
      role: "driver",
      acceptedTermsVersion: CURRENT_TERMS_VERSION,
    });

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/signup",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: form.toString(),
      remoteAddress: ip,
    });

    expectApiError(res, 415, "bad_request");
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
    expect(await throttleRow(testApp.db, "signup_ip", { ip })).toBeUndefined();
  });

  it("answers 415 to a urlencoded password reset request, sending no email", async () => {
    const { user, email } = await createUserWithSession(testApp.app, { role: "driver" });

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/password-reset/request",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: new URLSearchParams({ email }).toString(),
    });

    expectApiError(res, 415, "bad_request");
    expect(mailsTo(testApp.app, email)).toEqual([]);
    expect(await emailTokenRows(testApp.db, user.id, "password_reset")).toEqual([]);
  });

  it("answers 415 to a signup body without Content-Type, creating nothing", async () => {
    // A `fetch(url, { method: "POST", mode: "no-cors", body: new Blob([json]) })` is a simple
    // request without Content-Type: no preflight.
    const ip = uniqueIp();
    const email = uniqueEmail();
    const body = JSON.stringify({
      name: "Ricardo",
      email,
      password: PASSWORD,
      role: "driver",
      acceptedTermsVersion: CURRENT_TERMS_VERSION,
    });

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/signup",
      payload: Buffer.from(body),
      remoteAddress: ip,
    });

    expectApiError(res, 415, "bad_request");
    expect((await rowsFor(testApp.db, email)).users).toHaveLength(0);
    expect(await throttleRow(testApp.db, "signup_ip", { ip })).toBeUndefined();
  });

  it.each([
    ["text/plain", "text/plain", (body: string) => body],
    [
      "multipart/form-data",
      "multipart/form-data; boundary=X",
      (body: string) =>
        `--X\r\nContent-Disposition: form-data; name="json"\r\n\r\n${body}\r\n--X--\r\n`,
    ],
  ])("answers 415 to a %s login", async (_label, contentType, wrap) => {
    const body = JSON.stringify({ email: uniqueEmail(), password: "wrong password" });

    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/login",
      headers: { "content-type": contentType },
      payload: wrap(body),
    });

    expectApiError(res, 415, "bad_request");
  });

  it.each(["application/json", "application/json; charset=utf-8"])(
    "still reaches the login handler with the same body as %s",
    async (contentType) => {
      const res = await inject(testApp.app, {
        method: "POST",
        url: "/auth/login",
        headers: { "content-type": contentType },
        payload: JSON.stringify({ email: uniqueEmail(), password: "wrong password" }),
      });

      expectApiError(res, 401, "invalid_credentials");
    },
  );

  it("answers 413 payload_too_large to a body over 1 MiB", async () => {
    const res = await inject(testApp.app, {
      method: "POST",
      url: "/auth/signup",
      headers: { "content-type": "application/json" },
      payload: JSON.stringify({ email: uniqueEmail(), password: "x".repeat(1024 * 1024 + 1) }),
    });

    expectApiError(res, 413, "payload_too_large");
  });
});

describe("errors of the Fastify router", () => {
  it("answers 400 bad_request to a malformed URL, without echoing it", async () => {
    const res = await testApp.app.inject({ method: "GET", url: "/%E0%A4%A" });

    expectApiError(res, 400, "bad_request");
    expect(res.body).not.toContain("%E0");
    expect(res.body).not.toContain("%A4%A");
  });
});

function expectSecurityHeaders(
  headers: Record<string, string | string[] | number | undefined>,
  production: boolean,
): void {
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
  if (production) {
    expect(headers["strict-transport-security"]).toBe(HSTS_VALUE);
  } else {
    expect(headers["strict-transport-security"]).toBeUndefined();
  }
}

describe("security headers on every response (AC-16.3)", () => {
  it.each([
    ["a 200", "/health", 200],
    ["a 401", "/auth/me", 401],
    ["a 404", "/no-such-route", 404],
    ["a router 400 (malformed URL)", "/%E0%A4%A", 400],
  ])("writes the headers on %s (AC-16.3)", async (_label, url, status) => {
    const res = await testApp.app.inject({ method: "GET", url });

    expect(res.statusCode).toBe(status);
    expectSecurityHeaders(res.headers, false);
  });

  it("adds HSTS on every response with NODE_ENV=production (AC-16.3)", async () => {
    for (const [url, status] of [
      ["/health", 200],
      ["/auth/me", 401],
      ["/no-such-route", 404],
      ["/%E0%A4%A", 400],
    ] as const) {
      const res = await productionApp.app.inject({ method: "GET", url });

      expect(res.statusCode).toBe(status);
      expectSecurityHeaders(res.headers, true);
    }
  });

  it("omits HSTS outside production (AC-16.3)", async () => {
    const res = await testApp.app.inject({ method: "GET", url: "/health" });

    expect(res.statusCode).toBe(200);
    expect(res.headers["strict-transport-security"]).toBeUndefined();
  });
});

describe("x-server-time on every response (AC-21.1)", () => {
  it.each([
    ["a 200", "/health", 200],
    ["a 401", "/auth/me", 401],
    ["a 404", "/no-such-route", 404],
    ["a router 400 (malformed URL)", "/%E0%A4%A", 400],
  ])("writes the server time in milliseconds on %s (AC-21.1)", async (_label, url, status) => {
    const before = Date.now();
    const res = await testApp.app.inject({ method: "GET", url });
    const after = Date.now();

    expect(res.statusCode).toBe(status);
    const serverTime = Number(res.headers["x-server-time"]);
    expect(Number.isSafeInteger(serverTime)).toBe(true);
    expect(serverTime).toBeGreaterThanOrEqual(before);
    expect(serverTime).toBeLessThanOrEqual(after);
  });

  it("writes the server time on a router 414 too (AC-21.1)", async () => {
    const before = Date.now();
    const res = await testApp.app.inject({
      method: "GET",
      url: `/loads/${"a".repeat(200)}`,
    });
    const after = Date.now();

    expect(res.statusCode).toBe(414);
    expect(res.json()).toEqual({ code: "bad_request" });
    const serverTime = Number(res.headers["x-server-time"]);
    expect(serverTime).toBeGreaterThanOrEqual(before);
    expect(serverTime).toBeLessThanOrEqual(after);
  });
});
