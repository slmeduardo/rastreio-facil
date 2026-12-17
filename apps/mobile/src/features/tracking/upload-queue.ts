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
    if (result.data.shipperClosedAt !== undefined) {
      await markClosed(active.loadId, result.data.shipperClosedAt);
    }
    await trackingStore.remove(batch.map((point) => point.recordedAt));
  }
}

/** `"refused"`: the API did not accept the photo; it was dropped so another can be taken. */
export type PendingResult = UploadResult | "refused";

const REFUSED = ["receipt_too_far", "invalid_receipt", "invalid_body", "payload_too_large"];

let delivering: Promise<PendingResult> | null = null;

/**
 * Sends what waits on the device: the points and then the receipt photo, which closes the load
 * (section 6.4), or, for a load the shipper closed, the confirmation that nothing else is left. One
 * run at a time.
 */
export function uploadPending(api: ApiClient, scope: AccountScope): Promise<PendingResult> {
  delivering ??= deliver(api, scope).finally(() => {
    delivering = null;
  });
  return delivering;
}

async function deliver(api: ApiClient, scope: AccountScope): Promise<PendingResult> {
  const points = await uploadQueue(api, scope);
  const active = await trackingStore.getActive();
  const receipt = await trackingStore.getReceipt();
  // Every pending point goes first.
  if (points !== "sent" || active === null) {
    return points;
  }
  if (receipt === null) {
    if ((await trackingStore.getClosedAt()) === null) {
      return points;
    }
    const result = await loadApi.confirmSync(api, scope, active.loadId);
    if (!result.ok && !(result.error.kind === "api" && result.error.error.code === "not_found")) {
      return "kept";
    }
  } else {
    const result = await loadApi.sendReceipt(api, scope, active.loadId, receipt);
    if (!result.ok) {
      const code = result.error.kind === "api" ? result.error.error.code : null;
      if (code !== "not_found") {
        if (code === null || !REFUSED.includes(code)) {
          return "kept";
        }
        await trackingStore.removeReceipt();
        return "refused";
      }
    }
  }
  await endTracking();
  return "ended";
}

/** The shipper closed the load: stop collecting, but keep the queue until it is sent. */
export async function markClosed(loadId: string, closedAt: string): Promise<void> {
  await trackingStore.setClosed(loadId, closedAt);
  await stopLocationUpdates();
}

/** Stops collecting, then wipes. */
export async function endTracking(): Promise<void> {
  try {
    await stopLocationUpdates();
  } finally {
    await trackingStore.clear();
  }
}
