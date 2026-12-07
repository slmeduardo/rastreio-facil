export const TRACKING_POINTS_PATH = "/driver/loads/:id/points";
/** Room for a full batch (500 points, ~150 bytes each), far below the 1 MiB default. */
export const TRACKING_POINTS_BODY_LIMIT = 128 * 1024;
/** Tolerated difference between the phone and the server clocks. */
export const TRACKING_CLOCK_SKEW_MS = 5 * 60_000;
/** Most points one read returns (the newest ones). */
export const TRACKING_READ_MAX_POINTS = 5000;
