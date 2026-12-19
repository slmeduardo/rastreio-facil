import type { DriverActiveLoad } from "@rastreio/shared";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { CLOCK_WARNING_MIN_MS, clockOffsetMs, subscribeServerClock } from "@/api/server-clock";
import { Notice } from "@/components/ui/notice";
import { useAuth } from "@/features/auth/auth-context";
import { type DeviceTracking, syncTracking, type TrackingState } from "./tracking-control";
import { CLOCK_WRONG_TEXT } from "./tracking-texts";

function clockWarningNeeded(): boolean {
  return Math.abs(clockOffsetMs()) >= CLOCK_WARNING_MIN_MS;
}

/**
 * Warns the driver when the phone clock is 2 minutes or more off from the server (part 21,
 * AC-21.5). Reads the measured offset and follows changes as new responses arrive.
 */
export function TrackingClockNotice() {
  const wrong = useSyncExternalStore(subscribeServerClock, clockWarningNeeded, clockWarningNeeded);
  return wrong ? <Notice message={CLOCK_WRONG_TEXT} /> : null;
}

/**
 * Brings the device in line with each answer of `GET /driver/load`. Called for every state of the
 * home, so a load that ends elsewhere still stops and wipes the tracking on this phone.
 */
export function useTrackingSync(
  answer: DriverActiveLoad | null,
  fromSnapshot = false,
): {
  state: TrackingState;
  recheck(): void;
} {
  const { api, accountScope } = useAuth();
  const [device, setDevice] = useState<{ loadId: string; state: DeviceTracking } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    void round; // after a start or the settings, check again
    const scope = accountScope();
    if (answer === null || scope === null) {
      return;
    }
    let current = true;
    void syncTracking(api, scope, answer.load, fromSnapshot)
      .catch((): DeviceTracking => "off")
      .then((state) => {
        if (current) {
          setDevice({ loadId: answer.load?.id ?? "", state });
        }
      });
    return () => {
      current = false;
    };
  }, [api, accountScope, answer, round, fromSnapshot]);

  const recheck = useCallback(() => setRound((n) => n + 1), []);
  const load = answer?.load;
  const state: TrackingState =
    load === undefined || load === null
      ? "off"
      : device?.loadId === load.id
        ? device.state
        : "checking";
  return { state, recheck };
}
