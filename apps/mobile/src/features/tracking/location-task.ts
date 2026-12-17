import * as TaskManager from "expo-task-manager";
import { sessionStore } from "@/features/auth/session-store";
import { type DeviceLocation, handleLocations } from "./handle-locations";
import { LOCATION_TASK } from "./location-updates";

// Defined at bundle load (src/entry.ts): the system may start the app only to deliver positions.
TaskManager.defineTask<{ locations: DeviceLocation[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error !== null || !data) {
    return;
  }
  try {
    await handleLocations(sessionStore, data.locations);
  } catch {
    // Silent on purpose: an error may carry a position. The queue is sent on a later delivery.
  }
});
