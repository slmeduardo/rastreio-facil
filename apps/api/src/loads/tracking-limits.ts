import { RECEIPT_MAX_BYTES, RULES } from "@rastreio/shared";

const HOUR_MS = 3_600_000;

/** End of the tracking window: no receipt or shipper confirmation after it (section 6.4). */
export function trackingEndsAt(startedAt: Date): Date {
  return new Date(startedAt.getTime() + RULES.TRACKING_MAX_HOURS * HOUR_MS);
}

/** When a load without receipt nor confirmation becomes an unproven delivery (section 6.4). */
export function unprovenResultBy(startedAt: Date): Date {
  return new Date(
    startedAt.getTime() + (RULES.TRACKING_MAX_HOURS + RULES.UNPROVEN_SYNC_HOURS) * HOUR_MS,
  );
}

export const TRACKING_POINTS_PATH = "/driver/loads/:id/points";
/** Room for a full batch (500 points, ~150 bytes each), far below the 1 MiB default. */
export const TRACKING_POINTS_BODY_LIMIT = 128 * 1024;
export const RECEIPT_PATH = "/driver/loads/:id/receipt";
/** The photo in base64 plus the other fields. */
export const RECEIPT_BODY_LIMIT = Math.ceil(RECEIPT_MAX_BYTES / 3) * 4 + 1024;
/** Tolerated difference between the phone and the server clocks. */
export const TRACKING_CLOCK_SKEW_MS = 5 * 60_000;
/** Points are rounded down to this step: one point every 10 s per load at most (part 22). */
export const TRACKING_POINT_STEP_MS = 10_000;
/** Most points one read returns (the newest ones). */
export const TRACKING_READ_MAX_POINTS = 5000;
