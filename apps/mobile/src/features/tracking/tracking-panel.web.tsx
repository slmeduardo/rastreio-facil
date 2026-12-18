import type { DriverActiveLoad } from "@rastreio/shared";
import { useCallback } from "react";
import type { DeviceTracking } from "./tracking-control";

/** The web never collects location: tracking is started in the app on the phone. */
export function useTrackingSync(answer: DriverActiveLoad | null): {
  state: DeviceTracking;
  recheck(): void;
} {
  void answer;
  const recheck = useCallback(() => undefined, []);
  return { state: "off", recheck };
}
