import { CapacityExceededError } from "./http-errors.js";

/**
 * Per-process semaphore with a bounded FIFO queue: at most `max` tasks run at once and at most
 * `maxQueue` wait. When a task ends (resolving or throwing), its slot goes straight to the next one
 * in the queue. With the queue full, `run` rejects at once with `CapacityExceededError`.
 */
export class ConcurrencyLimiter {
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(
    private readonly max: number,
    private readonly maxQueue: number,
  ) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active += 1;
      return Promise.resolve();
    }
    if (this.waiting.length >= this.maxQueue) {
      return Promise.reject(new CapacityExceededError());
    }
    return new Promise((resolve) => {
      this.waiting.push(resolve);
    });
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) {
      // Handed over: `active` stays the same.
      next();
    } else {
      this.active -= 1;
    }
  }
}
