import { Logger } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../config/env.js";
import type { DatabaseService } from "../db/database.service.js";
import { THROTTLE_PURGE_EVERY_MS } from "./auth.constants.js";
import { resolveThrottleKeySecret, ThrottleService } from "./throttle.service.js";

/** No database: the service is built with stubs and `purgeExpired` is spied on. */
function service(): ThrottleService {
  const config = { get: () => "x".repeat(32) } as unknown as ConfigService<Env, true>;
  return new ThrottleService({} as DatabaseService, config);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ThrottleService: scheduled purge", () => {
  it("purges at boot, every 10 minutes, and no more after shutdown", async () => {
    const throttle = service();
    const purge = vi.spyOn(throttle, "purgeExpired").mockResolvedValue();

    await throttle.onModuleInit();
    expect(purge).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(THROTTLE_PURGE_EVERY_MS - 1);
    expect(purge).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(purge).toHaveBeenCalledTimes(2);

    await throttle.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(THROTTLE_PURGE_EVERY_MS * 3);
    expect(purge).toHaveBeenCalledTimes(2);
  });

  it("logs a failing purge without its message and runs the next cycle", async () => {
    const throttle = service();
    const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    const purge = vi
      .spyOn(throttle, "purgeExpired")
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error("ana@example.com"))
      .mockResolvedValue();

    await throttle.onModuleInit();
    await vi.advanceTimersByTimeAsync(THROTTLE_PURGE_EVERY_MS);
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy.mock.calls.flat().map(String).join("\n")).not.toContain("ana@example.com");

    await vi.advanceTimersByTimeAsync(THROTTLE_PURGE_EVERY_MS);
    expect(purge).toHaveBeenCalledTimes(3);
    await throttle.beforeApplicationShutdown();
  });

  it("waits for a purge in progress at shutdown", async () => {
    const throttle = service();
    let finish: () => void = () => {};
    const purge = vi.spyOn(throttle, "purgeExpired").mockResolvedValueOnce();
    purge.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    await throttle.onModuleInit();
    await vi.advanceTimersByTimeAsync(THROTTLE_PURGE_EVERY_MS);
    let closed = false;
    const shutdown = throttle.beforeApplicationShutdown().then(() => {
      closed = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(closed).toBe(false);

    finish();
    await shutdown;
    expect(closed).toBe(true);
  });
});

describe("resolveThrottleKeySecret", () => {
  it("uses the configured secret without warning", () => {
    const warn = vi.fn();

    expect(resolveThrottleKeySecret("c".repeat(32), warn)).toBe("c".repeat(32));
    expect(warn).not.toHaveBeenCalled();
  });

  it("without one, uses a single random secret per process and warns once", () => {
    const warn = vi.fn();

    const first = resolveThrottleKeySecret(undefined, warn);
    const second = resolveThrottleKeySecret(undefined, warn);

    expect(first.length).toBeGreaterThanOrEqual(32);
    expect(second).toBe(first);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain("THROTTLE_KEY_SECRET");
  });
});
