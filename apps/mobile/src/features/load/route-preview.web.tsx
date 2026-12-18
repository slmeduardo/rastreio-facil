import type { Place } from "@rastreio/shared";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { useWideWeb } from "@/navigation/use-wide-web";
import { colors } from "@/theme";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const SAO_PAULO: [number, number] = [-23.5505, -46.6333];

/** Pickup and dropoff on OpenStreetMap tiles (third-party requests, see docs/architecture/mobile.md). */
export function RoutePreview({ pickup, dropoff }: { pickup: Place | null; dropoff: Place | null }) {
  const wideWeb = useWideWeb();
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<{ view: L.Map; route: L.LayerGroup } | null>(null);

  useEffect(() => {
    if (container.current === null) {
      return;
    }
    const view = L.map(container.current, { center: SAO_PAULO, zoom: 10 });
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
      // The tile policy requires a referrer; only the origin, never the path (public/index.html).
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(view);
    map.current = { view, route: L.layerGroup().addTo(view) };
    return () => {
      view.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    map.current?.view.invalidateSize({ animate: wideWeb });
  }, [wideWeb]);

  useEffect(() => {
    const current = map.current;
    if (current === null) {
      return;
    }
    current.route.clearLayers();
    const points: [number, number][] = [];
    if (pickup !== null) {
      points.push([pickup.lat, pickup.lng]);
      L.circleMarker([pickup.lat, pickup.lng], {
        radius: 9,
        color: colors.surface,
        weight: 3,
        fillColor: colors.label,
        fillOpacity: 1,
      }).addTo(current.route);
    }
    if (dropoff !== null) {
      points.push([dropoff.lat, dropoff.lng]);
      L.marker([dropoff.lat, dropoff.lng], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          iconSize: [14, 14],
          iconAnchor: [7, 7],
          html: `<span style="display:block;box-sizing:border-box;width:14px;height:14px;background:${colors.label};"></span>`,
        }),
      }).addTo(current.route);
    }
    if (pickup !== null && dropoff !== null) {
      L.polyline(points, {
        color: colors.secondaryLabel,
        weight: 3,
        dashArray: "8 8",
      }).addTo(current.route);
    }
    if (points.length === 0) {
      current.view.setView(SAO_PAULO, 10);
      return;
    }
    current.view.fitBounds(L.latLngBounds(points), { maxZoom: 13, padding: [24, 24] });
  }, [pickup, dropoff]);

  return (
    <div
      ref={container}
      role="application"
      aria-label="Mapa da rota"
      style={{
        height: wideWeb ? "100%" : 260,
        flex: wideWeb ? 1 : undefined,
        width: "100%",
        isolation: "isolate",
      }}
    />
  );
}
