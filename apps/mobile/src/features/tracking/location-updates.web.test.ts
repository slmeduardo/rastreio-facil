import * as updates from "./location-updates.web";

describe("AC-23.3 — Localização na web", () => {
  it("AC-23.3 never grants location permission and has no position", async () => {
    await expect(updates.requestLocationPermission()).resolves.toBe(false);
    await expect(updates.requestForegroundLocationPermission()).resolves.toBe(false);
    await expect(updates.hasLocationPermission()).resolves.toBe(false);
    await expect(updates.currentPosition()).rejects.toThrow();
  });
});
