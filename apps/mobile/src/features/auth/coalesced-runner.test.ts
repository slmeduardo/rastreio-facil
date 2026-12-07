import { createCoalescedRunner } from "./coalesced-runner";

/** Lets pending promise callbacks run. */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A `run` the test finishes by hand, counting runs and runs at the same time. */
function heldRun() {
  const releases: (() => void)[] = [];
  const stats = { started: 0, inFlight: 0, maxInFlight: 0 };
  const run = jest.fn(async () => {
    stats.started += 1;
    stats.inFlight += 1;
    stats.maxInFlight = Math.max(stats.maxInFlight, stats.inFlight);
    try {
      await new Promise<void>((resolve) => releases.push(resolve));
    } finally {
      stats.inFlight -= 1;
    }
  });
  const release = async () => {
    releases.shift()?.();
    await flush();
  };
  return { run, stats, release };
}

describe("createCoalescedRunner", () => {
  it("three requests with the run held → one in progress and one queued (two runs)", async () => {
    const { run, stats, release } = heldRun();
    const runner = createCoalescedRunner(run, () => true);
    runner.request();
    runner.request();
    runner.request();
    await flush();
    expect(stats.started).toBe(1);
    await release();
    expect(stats.started).toBe(2);
    await release();
    expect(stats.started).toBe(2);
    expect(stats.maxInFlight).toBe(1);
  });

  it("a request during a run is not lost: it runs right after", async () => {
    const { run, stats, release } = heldRun();
    const runner = createCoalescedRunner(run, () => true);
    runner.request();
    await flush();
    runner.request();
    expect(stats.started).toBe(1);
    await release();
    expect(stats.started).toBe(2);
    await release();
    expect(stats.started).toBe(2);
  });

  it("with canRun false a request waits; resume after it turns true runs once", async () => {
    const run = jest.fn(async () => {});
    let allowed = false;
    const runner = createCoalescedRunner(run, () => allowed);
    runner.request();
    runner.request();
    await flush();
    expect(run).not.toHaveBeenCalled();
    runner.resume();
    await flush();
    expect(run).not.toHaveBeenCalled();
    allowed = true;
    runner.resume();
    runner.resume();
    await flush();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("resume without a request runs nothing", async () => {
    const run = jest.fn(async () => {});
    const runner = createCoalescedRunner(run, () => true);
    runner.resume();
    await flush();
    expect(run).not.toHaveBeenCalled();
  });

  it("resume during a run does not open a second loop", async () => {
    const { run, stats, release } = heldRun();
    const runner = createCoalescedRunner(run, () => true);
    runner.request();
    await flush();
    runner.request();
    runner.resume();
    runner.resume();
    await flush();
    expect(stats.inFlight).toBe(1);
    await release();
    await release();
    expect(stats.started).toBe(2);
    expect(stats.maxInFlight).toBe(1);
  });

  it("canRun turning false during a run keeps the queued request for resume", async () => {
    const { run, stats, release } = heldRun();
    let allowed = true;
    const runner = createCoalescedRunner(run, () => allowed);
    runner.request();
    await flush();
    runner.request();
    allowed = false;
    await release();
    expect(stats.started).toBe(1);
    allowed = true;
    runner.resume();
    await flush();
    expect(stats.started).toBe(2);
    await release();
  });

  it("cancel drops the queued request; the run in progress finishes", async () => {
    const { run, stats, release } = heldRun();
    const runner = createCoalescedRunner(run, () => true);
    runner.request();
    await flush();
    runner.request();
    runner.cancel();
    await release();
    expect(stats.started).toBe(1);
    expect(stats.inFlight).toBe(0);
    runner.resume();
    await flush();
    expect(stats.started).toBe(1);
  });

  it("a run that rejects → the runner goes on and never rejects", async () => {
    const run = jest
      .fn<Promise<void>, []>()
      .mockRejectedValueOnce(new Error("read failed"))
      .mockResolvedValue(undefined);
    const runner = createCoalescedRunner(run, () => true);
    runner.request();
    await flush();
    runner.request();
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("a run that throws synchronously is handled the same way", async () => {
    const run = jest
      .fn<Promise<void>, []>()
      .mockImplementationOnce(() => {
        throw new Error("boom");
      })
      .mockResolvedValue(undefined);
    const runner = createCoalescedRunner(run, () => true);
    runner.request();
    await flush();
    runner.request();
    await flush();
    expect(run).toHaveBeenCalledTimes(2);
  });
});

describe("a canRun that throws (plan 0013, decision 6)", () => {
  it("counts as not allowed: nothing runs, nothing throws, and resume runs once when it allows", async () => {
    const run = jest.fn(async () => {});
    const unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    try {
      let throws = true;
      const runner = createCoalescedRunner(run, () => {
        if (throws) {
          throw new Error("canRun failed");
        }
        return true;
      });
      expect(() => runner.request()).not.toThrow();
      expect(() => runner.resume()).not.toThrow();
      await flush();
      expect(run).not.toHaveBeenCalled();
      throws = false;
      runner.resume();
      runner.resume();
      await flush();
      expect(run).toHaveBeenCalledTimes(1);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("throwing while a run is in progress keeps the queued request for resume", async () => {
    const { run, stats, release } = heldRun();
    let throws = false;
    const runner = createCoalescedRunner(run, () => {
      if (throws) {
        throw new Error("canRun failed");
      }
      return true;
    });
    runner.request();
    await flush();
    runner.request();
    throws = true;
    await release();
    expect(stats.started).toBe(1);
    throws = false;
    runner.resume();
    await flush();
    expect(stats.started).toBe(2);
    await release();
  });
});
