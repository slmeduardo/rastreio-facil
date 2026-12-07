import type { TrackingStore } from "./tracking-types";

/** The web never collects location: nothing to keep. */
export const trackingStore: TrackingStore = {
  getActive: async () => null,
  setActive: async () => {},
  add: async () => {},
  oldest: async () => [],
  remove: async () => {},
  clear: async () => {},
};
