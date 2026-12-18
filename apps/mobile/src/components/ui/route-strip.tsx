import { View } from "react-native";
import Svg, { Circle, Polyline, Rect } from "react-native-svg";
import { colors } from "@/theme";

export type LatLng = { lat: number; lng: number };

export type DriverMapProps = {
  pickup: LatLng;
  dropoff: LatLng;
  truck?: LatLng | null;
  path?: readonly LatLng[];
  testID?: string;
};

const VIEW_WIDTH = 320;
const VIEW_HEIGHT = 240;
const MARGIN = 28;

type Point = { x: number; y: number };

function project(points: readonly LatLng[]): (point: LatLng) => Point {
  const lats = points.map((point) => point.lat);
  const lngs = points.map((point) => point.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const innerWidth = VIEW_WIDTH - MARGIN * 2;
  const innerHeight = VIEW_HEIGHT - MARGIN * 2;
  const latSpan = maxLat - minLat;
  const lngSpan = maxLng - minLng;
  const scaleX = lngSpan > 0 ? innerWidth / lngSpan : Number.POSITIVE_INFINITY;
  const scaleY = latSpan > 0 ? innerHeight / latSpan : Number.POSITIVE_INFINITY;
  const scale = Number.isFinite(Math.min(scaleX, scaleY)) ? Math.min(scaleX, scaleY) : 1;
  const offsetX = MARGIN + (innerWidth - lngSpan * scale) / 2;
  const offsetY = MARGIN + (innerHeight - latSpan * scale) / 2;
  return (point) => ({
    x: offsetX + (point.lng - minLng) * scale,
    y: offsetY + (maxLat - point.lat) * scale,
  });
}

const pointsText = (points: readonly Point[]): string =>
  points.map((point) => `${point.x},${point.y}`).join(" ");

/** Bounds of every point of a route for MapLibre's camera: [west, south, east, north]. */
export function routeBounds(
  points: readonly LatLng[],
): [west: number, south: number, east: number, north: number] {
  const lats = points.map((point) => point.lat);
  const lngs = points.map((point) => point.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const padLat = maxLat === minLat ? 0.01 : 0;
  const padLng = maxLng === minLng ? 0.01 : 0;
  return [minLng - padLng, minLat - padLat, maxLng + padLng, maxLat + padLat];
}

/**
 * The route drawn over graphite: pickup (white circle), dropoff (amber square), the path already
 * done in amber and what is left dashed, with the truck (amber dot, white ring) when there is one. Decorative: it is the
 * web/test fallback and sits under the native map when the tiles cannot load.
 */
export function RouteStrip({ pickup, dropoff, truck, path = [], testID }: DriverMapProps) {
  const all = [pickup, dropoff, ...path, ...(truck === null || truck === undefined ? [] : [truck])];
  const toPoint = project(all);
  const pickupPoint = toPoint(pickup);
  const dropoffPoint = toPoint(dropoff);
  const truckPoint = truck === null || truck === undefined ? null : toPoint(truck);
  const done = path.length >= 2 ? path.map(toPoint) : [];
  const lastDone: LatLng = truck ?? (path.length > 0 ? (path[path.length - 1] ?? pickup) : pickup);
  const remaining = [lastDone, dropoff].map(toPoint);

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      style={{ flex: 1, backgroundColor: colors.chrome, overflow: "hidden" }}
    >
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        // Top-aligned: the panel covers the lower part of the screen.
        preserveAspectRatio="xMidYMin meet"
      >
        <Polyline
          points={pointsText(remaining)}
          fill="none"
          stroke={colors.onChromeMuted}
          strokeWidth={3}
          strokeDasharray="6 6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {done.length >= 2 ? (
          <Polyline
            points={pointsText(done)}
            fill="none"
            stroke={colors.signal}
            strokeWidth={4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        <Circle
          cx={pickupPoint.x}
          cy={pickupPoint.y}
          r={8}
          fill={colors.onChrome}
          stroke={colors.chrome}
          strokeWidth={2}
        />
        <Rect
          x={dropoffPoint.x - 8}
          y={dropoffPoint.y - 8}
          width={16}
          height={16}
          rx={2}
          fill={colors.signal}
          stroke={colors.chrome}
          strokeWidth={2}
        />
        {truckPoint === null ? null : (
          // The truck: an amber dot with a white ring, apart from the pickup and the dropoff.
          <Circle
            cx={truckPoint.x}
            cy={truckPoint.y}
            r={9}
            fill={colors.signal}
            stroke={colors.onChrome}
            strokeWidth={3}
          />
        )}
      </Svg>
    </View>
  );
}
