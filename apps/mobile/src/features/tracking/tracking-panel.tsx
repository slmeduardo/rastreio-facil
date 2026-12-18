import type { DriverActiveLoad } from "@rastreio/shared";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/features/auth/auth-context";
import { type DeviceTracking, syncTracking, type TrackingState } from "./tracking-control";

/**
 * Brings the device in line with each answer of `GET /driver/load`. Called for every state of the
 * home, so a load that ends elsewhere still stops and wipes the tracking on this phone.
 */
export function useTrackingSync(answer: DriverActiveLoad | null): {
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
    void syncTracking(api, scope, answer.load)
      .catch((): DeviceTracking => "off")
      .then((state) => {
        if (current) {
          setDevice({ loadId: answer.load?.id ?? "", state });
        }
      });
    return () => {
      current = false;
    };
  }, [api, accountScope, answer, round]);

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
