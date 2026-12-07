import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUserWithSession, inject } from "../test/auth-fixtures.js";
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
