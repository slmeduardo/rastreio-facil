import type { DriverLoad, ReceiptRequest, TrackingPoint } from "@rastreio/shared";

/** The load tracked on this device and the account that consented to it. */
export type ActiveTracking = { loadId: string; userId: string };

/** API codes that refuse a receipt photo for good; only the code is kept on the device. */
export const RECEIPT_REFUSAL_CODES = [
  "receipt_too_far",
  "invalid_receipt",
  "invalid_body",
  "payload_too_large",
] as const;
export type ReceiptRefusalCode = (typeof RECEIPT_REFUSAL_CODES)[number];

export function isReceiptRefusalCode(code: string): code is ReceiptRefusalCode {
  return (RECEIPT_REFUSAL_CODES as readonly string[]).includes(code);
}

export type TrackingStore = {
  getActive(): Promise<ActiveTracking | null>;
  /** Drops the points of another load; keeps those of the same one. */
  setActive(active: ActiveTracking): Promise<void>;
  /** The last active load answered by the API, bound to the account that asked for it. */
  setLoadSnapshot(userId: string, load: DriverLoad): Promise<void>;
  getLoadSnapshot(userId: string): Promise<DriverLoad | null>;
  removeLoadSnapshot(): Promise<void>;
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
  /** The API code of a receipt refused in background, cleared by a new photo. */
  setReceiptRefusal(code: ReceiptRefusalCode): Promise<void>;
  getReceiptRefusal(): Promise<ReceiptRefusalCode | null>;
  removeReceiptRefusal(): Promise<void>;
  /** Wipes the active load, every point, the photo and the load snapshot. */
  clear(): Promise<void>;
};
