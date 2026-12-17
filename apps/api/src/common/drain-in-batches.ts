import type { Logger } from "@nestjs/common";
import { describeError } from "./safe-exception.filter.js";

export const BATCH_SIZE = 100;

/**
 * Handles what `next` returns (at most `BATCH_SIZE`) until nothing is left. `handle` must lock and
 * check its item again (another instance may have taken it), and a handled item must leave `next`.
 * One failing item never holds back the others; it is tried again in the next cycle.
 */
export async function drainInBatches<T>(
  next: () => Promise<T[]>,
  handle: (item: T) => Promise<void>,
  logger: Logger,
): Promise<void> {
  let more: boolean;
  do {
    const items = await next();
    let handled = 0;
    for (const item of items) {
      try {
        await handle(item);
        handled++;
      } catch (error: unknown) {
        logger.error(describeError(error));
      }
    }
    more = items.length === BATCH_SIZE && handled > 0;
  } while (more);
}
