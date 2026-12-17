import { CapacityExceededError } from "../common/http-errors.js";
import type { ThrottleScope } from "./auth.constants.js";
import type { ThrottleService } from "./throttle.service.js";
import type { ThrottleSubject } from "./throttle-key.js";

/**
 * Runs the part of an attempt that computes a password hash (login, signup, account deletion).
 * Refused for capacity (503), the attempt tested no password: one attempt of each scope it took is
 * given back before the error goes on, so retrying a burst never ends in 429.
 */
export async function refundOnCapacity<T>(
  throttle: ThrottleService,
  taken: readonly ThrottleScope[],
  subject: ThrottleSubject,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error: unknown) {
    if (error instanceof CapacityExceededError) {
      for (const scope of taken) await throttle.refund(scope, subject);
    }
    throw error;
  }
}
