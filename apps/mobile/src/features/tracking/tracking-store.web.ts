import type { TrackingStore } from "./tracking-types";

/** The web never collects location: nothing to keep. */
export const trackingStore: TrackingStore = {
  getActive: async () => null,
  setActive: async () => {},
  add: async () => {},
  oldest: async () => [],
  count: async () => 0,
  remove: async () => {},
  setReceipt: async () => {},
  getReceipt: async () => null,
  removeReceipt: async () => {},
  setClosed: async () => {},
  getClosedAt: async () => null,
  clear: async () => {},
};
