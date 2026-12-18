import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as MapLibreMap,
  Marker,
} from "@maplibre/maplibre-react-native";
import { useFocusEffect } from "expo-router";
import type { Feature, LineString } from "geojson";
import { useCallback, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { MAP_STYLE_URL } from "@/components/ui/map-style";
import { colors, spacing } from "@/theme";
import { type DriverMapProps, RouteStrip, routeBounds } from "./route-strip";

export type { DriverMapProps } from "./route-strip";

/** Full-screen MapLibre map of the driver (decision 0057); network failure falls back to the route. */
export function DriverMap({ pickup, dropoff, truck, path = [], testID }: DriverMapProps) {
  const { height: windowHeight } = useWindowDimensions();
  const [mapHeight, setMapHeight] = useState(0);
  const [failed, setFailed] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFailed(false);
    }, []),
  );
  const points = [
    pickup,
    dropoff,
    ...path,
    ...(truck === null || truck === undefined ? [] : [truck]),
  ];
  const pathData: Feature<LineString> | null =
    path.length >= 2
      ? {
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: path.map((point) => [point.lng, point.lat]),
          },
        }
      : null;
  // The bottom Panel takes at most 55% of the map: keep the route above it.
  const bottomPadding = Math.round((mapHeight > 0 ? mapHeight : windowHeight) * 0.55);

  return (
    <View
      testID={testID}
      onLayout={(event) => {
        const next = event.nativeEvent.layout.height;
        if (next > 0) {
          setMapHeight(next);
        }
      }}
      style={{ flex: 1, backgroundColor: colors.chrome, overflow: "hidden" }}
    >
      {failed ? (
        <RouteStrip pickup={pickup} dropoff={dropoff} truck={truck} path={path} />
      ) : (
        <MapLibreMap
          mapStyle={MAP_STYLE_URL}
          attribution
          attributionPosition={{ top: spacing.sm, right: spacing.sm }}
          logo={false}
          compass={false}
          touchRotate={false}
          touchPitch={false}
          onDidFailLoadingMap={() => setFailed(true)}
          style={{ flex: 1, backgroundColor: "transparent" }}
        >
          <Camera
            initialViewState={{
              bounds: routeBounds(points),
              bearing: 0,
              pitch: 0,
              padding: {
                top: spacing.xl,
                left: spacing.lg,
                right: spacing.lg,
                bottom: bottomPadding,
              },
            }}
          />
          {pathData === null ? null : (
            <GeoJSONSource id="driver-map-path" data={pathData}>
              <Layer
                id="driver-map-path-line"
                source="driver-map-path"
                type="line"
                paint={{
                  "line-color": colors.signal,
                  "line-width": 4,
                }}
                layout={{
                  "line-cap": "round",
                  "line-join": "round",
                }}
              />
            </GeoJSONSource>
          )}
          <Marker id="driver-map-pickup" lngLat={[pickup.lng, pickup.lat]}>
            <View
              style={{
                width: 18,
                height: 18,
                borderRadius: 9,
                backgroundColor: colors.onChrome,
                borderWidth: 2,
                borderColor: colors.chrome,
              }}
            />
          </Marker>
          <Marker id="driver-map-dropoff" lngLat={[dropoff.lng, dropoff.lat]}>
            <View
              style={{
                width: 18,
                height: 18,
                borderRadius: 2,
                backgroundColor: colors.signal,
                borderWidth: 2,
                borderColor: colors.chrome,
              }}
            />
          </Marker>
          {truck === null || truck === undefined ? null : (
            <Marker id="driver-map-truck" lngLat={[truck.lng, truck.lat]}>
              <View
                style={{
                  width: 22,
                  height: 14,
                  borderRadius: 4,
                  backgroundColor: colors.signal,
                  borderWidth: 2,
                  borderColor: colors.chrome,
                }}
              />
            </Marker>
          )}
        </MapLibreMap>
      )}
    </View>
  );
}
