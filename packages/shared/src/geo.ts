export interface Position {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_METERS = 6_371_000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

/** Great-circle distance (haversine). */
export function distanceMeters(a: Position, b: Position): number {
  const lat = Math.sin(toRadians(b.lat - a.lat) / 2);
  const lng = Math.sin(toRadians(b.lng - a.lng) / 2);
  const h = lat * lat + Math.cos(toRadians(a.lat)) * Math.cos(toRadians(b.lat)) * lng * lng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}
