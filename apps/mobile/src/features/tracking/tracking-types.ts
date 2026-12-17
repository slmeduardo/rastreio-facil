import type { TrackingPoint } from "@rastreio/shared";

/** The load tracked on this device and the account that consented to it. */
export type ActiveTracking = { loadId: string; userId: string };

export type TrackingStore = {
  getActive(): Promise<ActiveTracking | null>;
  /** Drops the points of another load; keeps those of the same one. */
  setActive(active: ActiveTracking): Promise<void>;
  /** Ignored unless `loadId` is the active one. A repeated device time is kept once. */
  add(loadId: string, points: readonly TrackingPoint[]): Promise<void>;
  oldest(limit: number): Promise<TrackingPoint[]>;
  remove(recordedAts: string[]): Promise<void>;
  /** Wipes the active load and every point. */
  clear(): Promise<void>;
};
