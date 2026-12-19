import type { Logger } from "@nestjs/common";
import { describeError } from "./safe-exception.filter.js";

/**
 * A task run once at boot and then every `everyMs` (decision 6 of plan 0006), for the purges of
 * expired rows. The Node clock only schedules: every deadline stays in the database.
 * - `start()` runs the task once and waits for it (a failure there fails the boot), then schedules
 *   it with an `unref`ed interval, so the timer never keeps the process alive; with
 *   `{ awaitFirstRun: false }` it schedules and starts the first run without waiting for it (used by
 *   the mail outbox so a slow SMTP server never blocks the API from listening), logging failures
 *   as scheduled runs do;
 * - a cycle is skipped while the previous run is still going;
 * - a failing scheduled run is logged with `describeError` only (never its message) and never brings
 *   the process down: the next cycle runs as usual;
 * - `stop()` clears the timer and waits for a run in progress. Call it in
 *   `beforeApplicationShutdown`, before DatabaseService closes the pool.
 */
export interface PeriodicTaskStartOptions {
  /** Defaults to true: wait for the first run and fail the call if it fails. */
  awaitFirstRun?: boolean;
}

export class PeriodicTask {
  private timer: ReturnType<typeof setInterval> | undefined;
  private running: Promise<void> | undefined;

  constructor(
    private readonly task: () => Promise<void>,
    private readonly everyMs: number,
    private readonly logger: Logger,
  ) {}

  async start(options: PeriodicTaskStartOptions = {}): Promise<void> {
    if (options.awaitFirstRun === false) {
      this.timer = setInterval(() => this.runScheduled(), this.everyMs);
      this.timer.unref();
      this.runScheduled();
      return;
    }
    await this.task();
    this.timer = setInterval(() => this.runScheduled(), this.everyMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }

  private runScheduled(): void {
    if (this.running !== undefined) return;
    this.running = Promise.resolve()
      .then(() => this.task())
      .catch((error: unknown) => {
        this.logger.error(describeError(error));
      })
      .finally(() => {
        this.running = undefined;
      });
  }
}
