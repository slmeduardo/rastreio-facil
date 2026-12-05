import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseService } from "../db/database.service.js";
import { EMAIL_TOKEN_PURGE_EVERY_MS } from "./auth.constants.js";
import { EmailTokenService } from "./email-token.service.js";

/** No database: `purgeExpired` is spied on. */
function service(): EmailTokenService {
  return new EmailTokenService({} as DatabaseService);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("EmailTokenService: scheduled purge", () => {
  it("purges at boot, every hour, and no more after shutdown", async () => {
    const tokens = service();
    const purge = vi.spyOn(tokens, "purgeExpired").mockResolvedValue();

    await tokens.onModuleInit();
    expect(purge).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(EMAIL_TOKEN_PURGE_EVERY_MS - 1);
    expect(purge).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(purge).toHaveBeenCalledTimes(2);

    await tokens.beforeApplicationShutdown();
    await vi.advanceTimersByTimeAsync(EMAIL_TOKEN_PURGE_EVERY_MS * 3);
    expect(purge).toHaveBeenCalledTimes(2);
  });

  it("logs a failing purge without its message and runs the next cycle", async () => {
    const tokens = service();
    const errorSpy = vi.spyOn(Logger.prototype, "error").mockImplementation(() => {});
    const purge = vi
      .spyOn(tokens, "purgeExpired")
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error("ana@example.com"))
      .mockResolvedValue();

    await tokens.onModuleInit();
    await vi.advanceTimersByTimeAsync(EMAIL_TOKEN_PURGE_EVERY_MS);
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(errorSpy.mock.calls.flat().map(String).join("\n")).not.toContain("ana@example.com");

    await vi.advanceTimersByTimeAsync(EMAIL_TOKEN_PURGE_EVERY_MS);
    expect(purge).toHaveBeenCalledTimes(3);
    await tokens.beforeApplicationShutdown();
  });
});
