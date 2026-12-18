import { CURRENT_TRACKING_CONSENT_VERSION, type DriverLoad } from "@rastreio/shared";
import type { ApiClient, ClientError } from "@/api/client";
import * as loadApi from "@/api/load-api";
import type { AccountScope } from "@/features/auth/session-store";
import {
  hasLocationPermission,
  requestLocationPermission,
  startLocationUpdates,
  stopLocationUpdates,
} from "./location-updates";
import { trackingStore } from "./tracking-store";
import { endTracking, markClosed, uploadPending } from "./upload-queue";

/** `"blocked"`: tracking here, but the system does not allow the location "all the time". */
export type DeviceTracking = "on" | "off" | "blocked";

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
): Promise<DeviceTracking> {
  const active = await trackingStore.getActive();
  if (active === null) {
    await stopLocationUpdates();
    return "off";
  }
  if (active.userId !== scope.userId || load?.id !== active.loadId || load.status !== "tracking") {
    await endTracking();
    return "off";
  }
  const closedAt = load.shipperClosedAt ?? (await trackingStore.getClosedAt());
  if (closedAt !== null) {
    await markClosed(active.loadId, closedAt);
    void uploadPending(api, scope).catch(() => {});
    return "off";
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
