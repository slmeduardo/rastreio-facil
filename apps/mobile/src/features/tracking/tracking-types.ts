import type { ReceiptRequest, TrackingPoint } from "@rastreio/shared";

/** The load tracked on this device and the account that consented to it. */
export type ActiveTracking = { loadId: string; userId: string };

export type TrackingStore = {
  getActive(): Promise<ActiveTracking | null>;
  /** Drops the points of another load; keeps those of the same one. */
  setActive(active: ActiveTracking): Promise<void>;
  /** Ignored unless `loadId` is the active one. A repeated device time is kept once. */
  add(loadId: string, points: readonly TrackingPoint[]): Promise<void>;
  oldest(limit: number): Promise<TrackingPoint[]>;
  /** How many points are waiting to be sent. */
  count(): Promise<number>;
  remove(recordedAts: string[]): Promise<void>;
  /** The receipt photo waiting to be sent (section 6.4). Ignored unless `loadId` is the active one. */
  setReceipt(loadId: string, receipt: ReceiptRequest): Promise<void>;
  getReceipt(): Promise<ReceiptRequest | null>;
  removeReceipt(): Promise<void>;
  /** Wipes the active load, every point and the photo. */
  clear(): Promise<void>;
};
