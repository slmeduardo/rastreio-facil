import { TRACKING_BATCH_MAX_POINTS } from "@rastreio/shared";
import type { ApiClient } from "@/api/client";
import * as loadApi from "@/api/load-api";
import type { AccountScope } from "@/features/auth/session-store";
import { stopLocationUpdates } from "./location-updates";
import { trackingStore } from "./tracking-store";

/** `"ended"`: the load left tracking, collection stopped and the queue was wiped. */
export type UploadResult = "sent" | "kept" | "ended";

let running: Promise<UploadResult> | null = null;

/** Sends the queue in batches, oldest first. One run at a time. */
export function uploadQueue(api: ApiClient, scope: AccountScope): Promise<UploadResult> {
  running ??= send(api, scope).finally(() => {
    running = null;
  });
  return running;
}

async function send(api: ApiClient, scope: AccountScope): Promise<UploadResult> {
  const active = await trackingStore.getActive();
  if (active === null || active.userId !== scope.userId) {
    return "kept";
  }
  for (;;) {
    const batch = await trackingStore.oldest(TRACKING_BATCH_MAX_POINTS);
    if (batch.length === 0) {
      return "sent";
    }
    const result = await loadApi.sendPoints(api, scope, active.loadId, batch);
    if (!result.ok) {
      // Only the API's own answer ends it; offline, 429, 5xx or a proxy page keep the points.
      if (result.error.kind === "api" && result.error.error.code === "not_found") {
        await endTracking();
        return "ended";
      }
      return "kept";
    }
    await trackingStore.remove(batch.map((point) => point.recordedAt));
  }
}

/** Stops collecting, then wipes. */
export async function endTracking(): Promise<void> {
  try {
    await stopLocationUpdates();
  } finally {
    await trackingStore.clear();
  }
}
