import type { DriverActiveLoad } from "@rastreio/shared";
import { useCallback } from "react";
import type { TrackingState } from "./tracking-control";

/** The web never collects location: tracking is started in the app on the phone. */
export function useTrackingSync(
  answer: DriverActiveLoad | null,
  fromSnapshot = false,
): {
  state: TrackingState;
  recheck(): void;
} {
  void answer;
  void fromSnapshot;
  const recheck = useCallback(() => undefined, []);
  return { state: "off", recheck };
}

/** The web never collects location: no clock warning. */
export function TrackingClockNotice() {
  return null;
}
