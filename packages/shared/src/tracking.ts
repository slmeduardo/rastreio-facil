import { z } from "zod";
import { TERMS_VERSION_MAX_LENGTH } from "./auth.ts";

/**
 * Version of the location consent text the driver accepts before tracking (section 6.3). The final
 * text is still a draft; changing it means a new version here.
 */
export const CURRENT_TRACKING_CONSENT_VERSION = "draft";

/** Most points in one upload; the app splits its offline queue. */
export const TRACKING_BATCH_MAX_POINTS = 500;

export const startTrackingRequestSchema = z.object({
  consentVersion: z.string().min(1).max(TERMS_VERSION_MAX_LENGTH),
});
export type StartTrackingRequest = z.infer<typeof startTrackingRequestSchema>;

export const trackingPointSchema = z.object({
  /** Device time (section 7). Also the idempotency key inside a load. */
  recordedAt: z.iso.datetime(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(100_000).nullable().optional(),
  isMocked: z.boolean().optional(),
});
export type TrackingPoint = z.infer<typeof trackingPointSchema>;

export const sendPointsRequestSchema = z.object({
  points: z.array(trackingPointSchema).min(1).max(TRACKING_BATCH_MAX_POINTS),
});
export type SendPointsRequest = z.infer<typeof sendPointsRequestSchema>;

/**
 * Both kinds can leave the app's queue: `accepted` are stored (now or before), `ignored` were
 * recorded outside the tracking period and are never stored.
 */
export interface SendPointsResponse {
  accepted: number;
  ignored: number;
  /** The shipper already closed the load: nothing recorded after this is kept. */
  shipperClosedAt?: string;
}

/** What the shipper of a load sees while it is tracked. Points are oldest first. */
export interface LoadTracking {
  startedAt: string;
  /** Device time of the newest point, or null before the first one. */
  lastSignalAt: string | null;
  points: { recordedAt: string; lat: number; lng: number }[];
}
