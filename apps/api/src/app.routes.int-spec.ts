import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { assertDefaultInjectIpUnused } from "./db/test-database.js";
import { expectApiError } from "./test/auth-fixtures.js";
import { createTestApp, type TestApp } from "./test/test-app.js";

/**
 * Closed by default: every route registered in Fastify, called without a token, answers
 * 401 unauthorized, except the ones below. Making a route public means editing this list.
 */
const PUBLIC_ROUTES = [
  "GET /health",
  "HEAD /health",
  "POST /auth/signup",
  "POST /auth/login",
  "POST /auth/password-reset/request",
  "POST /auth/password-reset/confirm",
  "POST /auth/email-verification/confirm",
  // No session: authenticated by the signature of the provider. A request with no body is `400`.
  "POST /webhooks/pix",
  // Support panel (part 12): no admin session before the code; the body is validated (`400`).
  "POST /admin/login",
  "POST /admin/login/verify",
];

/** The preflight route of @fastify/cors (no Nest guard): skipped by the walk, but required. */
const CORS_PREFLIGHT_ROUTE = "OPTIONS *";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  try {
    await assertDefaultInjectIpUnused(testApp.db);
  } finally {
    await testApp.app.close();
  }
});

type Method = "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE";
const METHODS = new Set<string>(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]);

function isMethod(value: string): value is Method {
  return METHODS.has(value);
}

describe("access to every registered route", () => {
  it("registers routes, all with a known method", () => {
    const routes = [...new Set(testApp.routes)];
    expect(routes).toContain(CORS_PREFLIGHT_ROUTE);
    expect(routes.length).toBeGreaterThan(PUBLIC_ROUTES.length);
    for (const route of routes) {
      if (route === CORS_PREFLIGHT_ROUTE) continue;
      const [method = ""] = route.split(" ");
      expect(isMethod(method), route).toBe(true);
    }
  });

  it("answers 401 without a token, except on the public routes", async () => {
    const reachedWithoutToken: string[] = [];
    for (const route of [...new Set(testApp.routes)].sort()) {
      const [method = "", path = ""] = route.split(" ");
      if (!isMethod(method)) continue;
      const url = path.replace(/:[A-Za-z0-9_]+/g, randomUUID());
      const res = await testApp.app.inject({ method, url });

      if (PUBLIC_ROUTES.includes(route)) {
        expect(res.statusCode, route).not.toBe(401);
        expect(res.statusCode, route).toBeLessThan(500);
        reachedWithoutToken.push(route);
      } else if (method === "HEAD") {
        // HEAD responses have no body: only the status can be checked.
        expect(res.statusCode, route).toBe(401);
      } else {
        expectApiError(res, 401, "unauthorized");
      }
    }
    expect(reachedWithoutToken).toEqual([...PUBLIC_ROUTES].sort());
  });
});
