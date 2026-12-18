import type { LoadTracking } from "@rastreio/shared";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { colors } from "@/theme";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

/** Route and last position over OpenStreetMap tiles (third-party requests, see docs/architecture/mobile.md). */
export function TrackingMap({
  points,
  height = 320,
}: {
  points: LoadTracking["points"];
  height?: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<{ view: L.Map; route: L.LayerGroup; fitted: boolean } | null>(null);

  useEffect(() => {
    if (container.current === null) {
      return;
    }
    const view = L.map(container.current);
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
      // The tile policy requires a referrer; only the origin, never the path (public/index.html).
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(view);
    map.current = { view, route: L.layerGroup().addTo(view), fitted: false };
    return () => {
      view.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const current = map.current;
    const path = points.map((point): [number, number] => [point.lat, point.lng]);
    const last = path.at(-1);
    if (current === null || last === undefined) {
      return;
    }
    current.route.clearLayers();
    // DESIGN.md: the route in graphite, the truck in amber outlined in graphite.
    L.polyline(path, { color: colors.chrome, weight: 4 }).addTo(current.route);
    L.circleMarker(last, {
      radius: 9,
      color: colors.chrome,
      weight: 3,
      fillColor: colors.signal,
      fillOpacity: 1,
    }).addTo(current.route);
    if (current.fitted) {
      return; // keeps the zoom the shipper chose
    }
    current.view.fitBounds(L.latLngBounds(path), { maxZoom: 14, padding: [24, 24] });
    current.fitted = true;
  }, [points]);

  return (
    <div
      ref={container}
      role="application"
      aria-label="Mapa do trajeto"
      style={{ height, width: "100%", isolation: "isolate" }}
    />
  );
}
