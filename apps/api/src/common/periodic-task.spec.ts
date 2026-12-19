import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PeriodicTask } from "./periodic-task.js";

const EVERY_MS = 1000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function setup(task: () => Promise<void>) {
  const logger = new Logger("PeriodicTaskSpec");
  const error = vi.spyOn(logger, "error").mockImplementation(() => {});
  return { periodic: new PeriodicTask(task, EVERY_MS, logger), error };
}

describe("PeriodicTask", () => {
  it("runs at start, then every interval, and no more after stop", async () => {
    const task = vi.fn(() => Promise.resolve());
    const { periodic } = setup(task);

    await periodic.start();
    expect(task).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(EVERY_MS - 1);
    expect(task).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(task).toHaveBeenCalledTimes(2);

    await periodic.stop();
    await vi.advanceTimersByTimeAsync(EVERY_MS * 3);
    expect(task).toHaveBeenCalledTimes(2);
  });

  it("fails the start when the first run fails, and schedules nothing", async () => {
    const task = vi.fn(() => Promise.reject(new Error("boom")));
    const { periodic } = setup(task);

    await expect(periodic.start()).rejects.toThrow("boom");
    await vi.advanceTimersByTimeAsync(EVERY_MS * 3);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it("AC-08.2 start without awaitFirstRun resolves while the first run is still pending", async () => {
    let finish: () => void = () => {};
    const task = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const { periodic } = setup(task);

    await expect(periodic.start({ awaitFirstRun: false })).resolves.toBeUndefined();
    expect(task).toHaveBeenCalledTimes(1);

    const stop = periodic.stop();
    finish();
    await stop;
  });

  it("logs a failing run without its message and runs the next cycle", async () => {
    const task = vi
      .fn(() => Promise.resolve())
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error("ana@example.com"));
    const { periodic, error } = setup(task);

    await periodic.start();
    await vi.advanceTimersByTimeAsync(EVERY_MS);
    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls.flat().map(String).join("\n")).not.toContain("ana@example.com");

    await vi.advanceTimersByTimeAsync(EVERY_MS);
    expect(task).toHaveBeenCalledTimes(3);
    await periodic.stop();
  });

  it("logs a task that throws synchronously, without its message", async () => {
    const task = vi
      .fn((): Promise<void> => Promise.resolve())
      .mockResolvedValueOnce()
      .mockImplementationOnce(() => {
        throw new Error("ana@example.com");
      });
    const { periodic, error } = setup(task);

    await periodic.start();
    await vi.advanceTimersByTimeAsync(EVERY_MS);

    expect(error).toHaveBeenCalledOnce();
    expect(error.mock.calls.flat().map(String).join("\n")).not.toContain("ana@example.com");
    await periodic.stop();
  });

  it("skips a cycle while the previous run is still going, and stop waits for it", async () => {
    let finish: () => void = () => {};
    const task = vi
      .fn(() => Promise.resolve())
      .mockResolvedValueOnce()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      );
    const { periodic } = setup(task);

    await periodic.start();
    await vi.advanceTimersByTimeAsync(EVERY_MS * 3);
    expect(task).toHaveBeenCalledTimes(2);

    let stopped = false;
    const stop = periodic.stop().then(() => {
      stopped = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(stopped).toBe(false);

    finish();
    await stop;
    expect(stopped).toBe(true);
  });
});
