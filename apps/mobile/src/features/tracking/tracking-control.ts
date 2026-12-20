import { CURRENT_TRACKING_CONSENT_VERSION, type DriverLoad } from "@rastreio/shared";
import type { ApiClient, ClientError } from "@/api/client";
import * as loadApi from "@/api/load-api";
import { correctedNow } from "@/api/server-clock";
import type { AccountScope } from "@/features/auth/session-store";
import {
  hasLocationPermission,
  requestLocationPermission,
  startLocationUpdates,
  stopLocationUpdates,
} from "./location-updates";
import { trackingStore } from "./tracking-store";
import { endTracking, hasPendingUpload, uploadPending } from "./upload-queue";

/** Bumped when `startTracking` stores the active load, so stale `linked` answers never wipe it. */
let startGeneration = 0;

/** `"blocked"`: tracking here, but the system does not allow the location "all the time". */
export type DeviceTracking = "on" | "off" | "blocked" | "expired";

/** End of the tracking window in milliseconds, or null outside tracking or without a deadline. */
export function trackingWindowEndsAt(load: DriverLoad | null): number | null {
  if (load === null || load.status !== "tracking" || load.trackingEndsAt === null) return null;
  const endsAt = Date.parse(load.trackingEndsAt);
  return Number.isFinite(endsAt) ? endsAt : null;
}

/** True once the corrected clock reaches `trackingEndsAt` (section 6.4). */
export function trackingWindowEnded(load: DriverLoad | null, now = correctedNow()): boolean {
  const endsAt = trackingWindowEndsAt(load);
  return endsAt !== null && now >= endsAt;
}

/** `"checking"`: the first sync of the load has not answered yet. */
export type TrackingState = DeviceTracking | "checking";

export type StartResult =
  | { kind: "started"; load: DriverLoad | null }
  | { kind: "permission" }
  | { kind: "api"; error: ClientError }
  | { kind: "device" }
  | { kind: "aborted" };

/** Only after the driver accepted the consent text (section 6.3). */
export async function startTracking(
  api: ApiClient,
  scope: AccountScope,
  loadId: string,
): Promise<StartResult> {
  try {
    if (!(await requestLocationPermission())) {
      return { kind: "permission" };
    }
    const result = await loadApi.startTracking(api, scope, loadId, {
      consentVersion: CURRENT_TRACKING_CONSENT_VERSION,
    });
    if (scope.signal.aborted) {
      return { kind: "aborted" };
    }
    if (!result.ok) {
      return { kind: "api", error: result.error };
    }
    await trackingStore.setActive({ loadId, userId: scope.userId });
    startGeneration += 1;
    await startLocationUpdates();
    // The account changed meanwhile and its cleanup may have run before the lines above.
    if (scope.signal.aborted) {
      await endTracking();
      return { kind: "aborted" };
    }
    return { kind: "started", load: result.data.load };
  } catch {
    return { kind: "device" };
  }
}

/**
 * Makes the device match the load just read from the API: resumes and uploads what was already
 * consented to here, or stops and wipes. Never starts a tracking and never asks for permission.
 */
export async function syncTracking(
  api: ApiClient,
  scope: AccountScope,
  load: DriverLoad | null,
  fromSnapshot = false,
): Promise<DeviceTracking> {
  const generation = startGeneration;
  const active = await trackingStore.getActive();
  if (active === null) {
    await stopLocationUpdates();
    return "off";
  }
  if (active.userId !== scope.userId || load?.id !== active.loadId || load.status !== "tracking") {
    const staleLinked =
      load?.status === "linked" && (load.id === active.loadId || generation !== startGeneration);
    if (fromSnapshot || staleLinked) {
      // The snapshot may be stale, and a `linked` answer requested before this device started
      // tracking cannot undo the active queue.
      return "off";
    }
    await endTracking();
    return "off";
  }
  if (trackingWindowEnded(load)) {
    // The 96 h window ended: stop collecting only once the queue is empty, retrying the upload
    // on each sync while a receipt photo or points are still waiting.
    if (await hasPendingUpload()) {
      void uploadPending(api, scope)
        .then(async () => {
          if (!(await hasPendingUpload())) {
            await stopLocationUpdates();
          }
        })
        .catch(() => {});
    } else {
      await stopLocationUpdates();
    }
    return "expired";
  }
  void uploadPending(api, scope).catch(() => {});
  if (!(await hasLocationPermission())) {
    return "blocked";
  }
  if (scope.signal.aborted) {
    return "off";
  }
  await startLocationUpdates();
  if (scope.signal.aborted) {
    await stopLocationUpdates();
    return "off";
  }
  return "on";
}
