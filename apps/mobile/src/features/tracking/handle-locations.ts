import { type TrackingPoint, trackingPointSchema } from "@rastreio/shared";
import { correctLocationTimes } from "@/api/server-clock";
import type { SessionStore } from "@/features/auth/session-store";
import { stopLocationUpdates } from "./location-updates";
import { trackingWindowEnded } from "./tracking-control";
import { trackingStore } from "./tracking-store";
import { endTracking, hasPendingUpload, uploadPending } from "./upload-queue";

/** At most one background upload per minute (the API limits uploads per account). */
const UPLOAD_EVERY_MS = 60_000;
let lastUpload = 0;

/** The part of a device position that is kept. */
export type DeviceLocation = {
  timestamp: number;
  mocked?: boolean;
  coords: { latitude: number; longitude: number; accuracy: number | null };
};

function toPoint({ mocked, coords }: DeviceLocation, recordedAtMs: number): TrackingPoint[] {
  const { accuracy } = coords;
  const parsed = trackingPointSchema.safeParse({
    recordedAt: new Date(recordedAtMs).toISOString(),
    lat: coords.latitude,
    lng: coords.longitude,
    accuracyMeters: accuracy === null || accuracy < 0 ? null : Math.min(accuracy, 100_000),
    isMocked: mocked ?? false,
  });
  return parsed.success ? [parsed.data] : [];
}

/** One delivery of the background task. Never log what comes in here (section 13). */
export async function handleLocations(
  session: SessionStore,
  locations: readonly DeviceLocation[],
): Promise<void> {
  await session.hydrate(); // the app may have been started only for this delivery
  const scope = session.accountScope();
  if (scope === null) {
    // Signed out: stop. Without a token while signed in is a sign-in or logout under way.
    if (session.getState().status === "signedOut") {
      await stopLocationUpdates();
    }
    return;
  }
  const active = await trackingStore.getActive();
  if (active === null || active.userId !== scope.userId) {
    await endTracking();
    return;
  }
  const snapshot = await trackingStore.getLoadSnapshot(scope.userId);
  if (trackingWindowEnded(snapshot)) {
    // Past the 96 h deadline: drop new positions, retry the pending queue and keep the task
    // alive only while there is something left to send (section 6.4). Same pace as before.
    if (Date.now() - lastUpload >= UPLOAD_EVERY_MS) {
      lastUpload = Date.now();
      await uploadPending(session.api, scope).catch(() => {});
    }
    if (!(await hasPendingUpload())) {
      await stopLocationUpdates();
    }
    return;
  }
  const phoneNowMs = Date.now();
  const recordedAtMs = correctLocationTimes(
    locations.map((location) => location.timestamp),
    phoneNowMs,
  );
  await trackingStore.add(
    active.loadId,
    locations.flatMap((location, index) =>
      toPoint(location, recordedAtMs[index] ?? location.timestamp),
    ),
  );
  if (Date.now() - lastUpload >= UPLOAD_EVERY_MS) {
    lastUpload = Date.now();
    await uploadPending(session.api, scope);
  }
}
