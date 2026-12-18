import type { Load, LoadTracking, Place } from "@rastreio/shared";
import { useCallback } from "react";
import { View } from "react-native";
import type { ApiClient, RequestScope } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { FormAlert } from "@/components/form-alert";
import { TrackingMap } from "@/features/tracking/tracking-map";
import { useApiQuery } from "@/hooks/use-api-query";
import { RoutePreview } from "./route-preview";

export const LOAD_TRACKING_POLL_MS = 30_000;

const poll = () => LOAD_TRACKING_POLL_MS;

const mapFrame =
  process.env.EXPO_OS === "web" ? { height: 260, width: "100%" as const } : undefined;

function LiveMap({ loadId }: { loadId: string }) {
  const request = useCallback(
    (client: ApiClient, scope: RequestScope) => loadApi.getLoadTracking(client, scope, loadId),
    [loadId],
  );
  const { data, error } = useApiQuery<LoadTracking>(request, poll);
  if (data === null) {
    return <FormAlert message={error === null ? null : messageForSignedInAction(error)} />;
  }
  return (
    <>
      <TrackingMap points={data.points} />
      <FormAlert message={error === null ? null : messageForSignedInAction(error)} />
    </>
  );
}

/** The map of a load: live tracking while it is tracked, otherwise the planned route. */
export function LoadMap({ load }: { load: Load }) {
  if (load.status === "tracking" && load.shipperClosedAt === undefined) {
    return <LiveMap loadId={load.id} />;
  }
  const pickup: Place = {
    label: load.pickup.address,
    lat: load.pickup.lat,
    lng: load.pickup.lng,
  };
  const dropoff: Place = {
    label: load.dropoff.address,
    lat: load.dropoff.lat,
    lng: load.dropoff.lng,
  };
  return (
    <View style={mapFrame}>
      <RoutePreview pickup={pickup} dropoff={dropoff} />
    </View>
  );
}
