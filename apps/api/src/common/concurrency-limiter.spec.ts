import { describe, expect, it } from "vitest";
import { ConcurrencyLimiter } from "./concurrency-limiter.js";
import { CapacityExceededError } from "./http-errors.js";

/** A task whose end is controlled by the test. */
function controlled(log: string[], name: string) {
  let finish: (fail?: boolean) => void = () => {};
  const task = () =>
    new Promise<string>((resolve, reject) => {
      log.push(`start ${name}`);
      finish = (fail = false) => (fail ? reject(new Error(name)) : resolve(name));
    });
  return { task, finish: (fail?: boolean) => finish(fail) };
}

/** Lets pending promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe("ConcurrencyLimiter", () => {
  it("starts a third task only when one of the two running ends", async () => {
    const limiter = new ConcurrencyLimiter(2, 16);
    const log: string[] = [];
    const a = controlled(log, "a");
    const b = controlled(log, "b");
    const c = controlled(log, "c");

    const runs = [limiter.run(a.task), limiter.run(b.task), limiter.run(c.task)];
    await flush();
    expect(log).toEqual(["start a", "start b"]);

    b.finish();
    await flush();
    expect(log).toEqual(["start a", "start b", "start c"]);

    a.finish();
    c.finish();
    await expect(Promise.all(runs)).resolves.toEqual(["a", "b", "c"]);
  });

  it("starts the queued tasks in arrival order (FIFO)", async () => {
    const limiter = new ConcurrencyLimiter(1, 16);
    const log: string[] = [];
    const tasks = ["a", "b", "c", "d"].map((name) => controlled(log, name));

    const runs = tasks.map((t) => limiter.run(t.task));
    for (const t of tasks) {
      await flush();
      t.finish();
    }

    await Promise.all(runs);
    expect(log).toEqual(["start a", "start b", "start c", "start d"]);
  });

  it("refuses the 19th task with CapacityExceededError when 2 run and 16 wait", async () => {
    const limiter = new ConcurrencyLimiter(2, 16);
    const log: string[] = [];
    const tasks = Array.from({ length: 18 }, (_, i) => controlled(log, String(i)));
    const runs = tasks.map((t) => limiter.run(t.task));
    await flush();

    await expect(limiter.run(async () => "late")).rejects.toBeInstanceOf(CapacityExceededError);

    for (const t of tasks) {
      await flush();
      t.finish();
    }
    await Promise.all(runs);
    expect(log).toHaveLength(18);
    // With the queue drained there is room again.
    await expect(limiter.run(async () => "again")).resolves.toBe("again");
  });

  it("frees the slot when a task throws", async () => {
    const limiter = new ConcurrencyLimiter(1, 0);
    const log: string[] = [];
    const failing = controlled(log, "failing");

    const run = limiter.run(failing.task);
    await flush();
    await expect(limiter.run(async () => "busy")).rejects.toBeInstanceOf(CapacityExceededError);

    failing.finish(true);
    await expect(run).rejects.toThrow("failing");
    await expect(limiter.run(async () => "free")).resolves.toBe("free");
  });

  it("frees the slot when a task throws synchronously", async () => {
    const limiter = new ConcurrencyLimiter(1, 0);

    await expect(
      limiter.run(() => {
        throw new Error("sync");
      }),
    ).rejects.toThrow("sync");
    await expect(limiter.run(async () => "free")).resolves.toBe("free");
  });
});
