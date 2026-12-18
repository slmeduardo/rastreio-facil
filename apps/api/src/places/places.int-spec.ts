import type { PlaceReverseResponse } from "@rastreio/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUserWithSession, expectApiError, inject } from "../test/auth-fixtures.js";
import { createTestApp, type TestApp } from "../test/test-app.js";

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
});

afterAll(async () => {
  await testApp.app.close();
});

describe("GET /places/search", () => {
  it("finds places ignoring accents, for the shipper only", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const driver = await createUserWithSession(testApp.app, { role: "driver" });
    const search = (token: string) =>
      inject(testApp.app, {
        method: "GET",
        url: "/places/search?q=sao%20paulo",
        headers: { authorization: `Bearer ${token}` },
      });

    const res = await search(shipper.token);
    expect(res.statusCode).toBe(200);
    expect(res.json().places[0].label).toContain("São Paulo");
    expect((await search(driver.token)).statusCode).toBe(403);
  });
});

describe("GET /places/reverse (AC-04.4)", () => {
  const reverse = (token: string, query: string) =>
    inject(testApp.app, {
      method: "GET",
      url: `/places/reverse?${query}`,
      headers: { authorization: `Bearer ${token}` },
    });

  it("AC-04.4 resolves the catalog place with the coordinates that were asked for", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const res = await reverse(shipper.token, "lat=-23.5646&lng=-46.6527");
    expect(res.statusCode).toBe(200);
    expect(res.json<PlaceReverseResponse>().place).toEqual({
      label: "Avenida Paulista, 1000 - São Paulo, SP",
      lat: -23.5646,
      lng: -46.6527,
    });
  });

  it("AC-04.4 falls back to a formatted map point farther than 1 km from the catalog", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const res = await reverse(shipper.token, "lat=-10.12345&lng=-50.54321");
    expect(res.statusCode).toBe(200);
    expect(res.json<PlaceReverseResponse>().place).toEqual({
      label: "Ponto no mapa (-10.12345, -50.54321)",
      lat: -10.12345,
      lng: -50.54321,
    });
  });

  it("AC-04.4 refuses an out-of-range latitude or a missing longitude with 400", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    expectApiError(await reverse(shipper.token, "lat=91&lng=-46.6527"), 400, "invalid_body");
    expectApiError(await reverse(shipper.token, "lat=-23.5646"), 400, "invalid_body");
  });

  it("AC-04.4 refuses empty coordinates instead of reading them as zero", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    expectApiError(await reverse(shipper.token, "lat=&lng="), 400, "invalid_body");
  });

  it("AC-04.4 has the same access as the place search", async () => {
    const shipper = await createUserWithSession(testApp.app, { role: "shipper" });
    const driver = await createUserWithSession(testApp.app, { role: "driver" });

    expect((await reverse(shipper.token, "lat=-23.5646&lng=-46.6527")).statusCode).toBe(200);
    expectApiError(await reverse(driver.token, "lat=-23.5646&lng=-46.6527"), 403, "forbidden");
    const anonymous = await inject(testApp.app, {
      method: "GET",
      url: "/places/reverse?lat=-23.5646&lng=-46.6527",
    });
    expectApiError(anonymous, 401, "unauthorized");
  });
});
