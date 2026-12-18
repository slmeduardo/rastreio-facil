import { type DriverMapProps, RouteStrip } from "./route-strip";

export type { DriverMapProps } from "./route-strip";

/** On the web the driver has no map: the drawn route replaces it (decision 0057). */
export function DriverMap(props: DriverMapProps) {
  return <RouteStrip {...props} />;
}
