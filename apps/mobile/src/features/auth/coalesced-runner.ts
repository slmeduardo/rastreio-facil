export type CoalescedRunner = {
  /** Marks a run as wanted and starts it if allowed and nothing is running. */
  request(): void;
  /** Starts a wanted run if it is now allowed (called when `canRun` may have turned true). */
  resume(): void;
  /** Drops a wanted run; one already running finishes. */
  cancel(): void;
};

/**
 * Runs `run` on request, never two at once: a burst of requests becomes at most one run in
 * progress and one queued, and a request during a run is never lost (the loop runs once more).
 * While `canRun()` is false a request only waits for `resume()`; a `canRun` that throws counts as
 * not allowed. Never rejects: a `run` that rejects changes nothing, and the next request tries
 * again.
 */
export function createCoalescedRunner(
  run: () => Promise<void>,
  canRun: () => boolean,
): CoalescedRunner {
  let pending = false;
  let running = false;

  function allowed(): boolean {
    try {
      return canRun();
    } catch {
      return false; // the request stays pending until a resume() finds it allowed
    }
  }

  async function loop(): Promise<void> {
    running = true;
    try {
      while (pending && allowed()) {
        pending = false;
        try {
          await run();
        } catch {
          // Nothing changes; the next request tries again.
        }
      }
    } finally {
      running = false;
    }
  }

  function resume(): void {
    // The guard against a second loop lives here, so every caller may call it at any time.
    if (running || !pending || !allowed()) {
      return;
    }
    void loop();
  }

  return {
    request() {
      pending = true;
      resume();
    },
    resume,
    cancel() {
      pending = false;
    },
  };
}
