import type { LoadTracking } from "@rastreio/shared";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

/** Route and last position over OpenStreetMap tiles (third-party requests, see docs/architecture/mobile.md). */
export function TrackingMap({ points }: { points: LoadTracking["points"] }) {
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
    L.polyline(path).addTo(current.route);
    L.circleMarker(last, { radius: 8, fillOpacity: 1 }).addTo(current.route);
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
      style={{ height: 320, width: "100%", isolation: "isolate" }}
    />
  );
}
