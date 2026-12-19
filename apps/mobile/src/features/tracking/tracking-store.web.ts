import type { TrackingStore } from "./tracking-types";

/** The web never collects location: nothing to keep. */
export const trackingStore: TrackingStore = {
  getActive: async () => null,
  setActive: async () => {},
  setLoadSnapshot: async () => {},
  getLoadSnapshot: async () => null,
  removeLoadSnapshot: async () => {},
  add: async () => {},
  oldest: async () => [],
  count: async () => 0,
  remove: async () => {},
  setReceipt: async () => false,
  getReceipt: async () => null,
  removeReceipt: async () => {},
  setReceiptRefusal: async () => {},
  getReceiptRefusal: async () => null,
  removeReceiptRefusal: async () => {},
  clear: async () => {},
};
