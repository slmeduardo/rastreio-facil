import type { Place, PlaceReverseResponse } from "@rastreio/shared";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";

const TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const SAO_PAULO = { lat: -23.5505, lng: -46.6333 };

type Position = { lat: number; lng: number };

function pinIcon(): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    html: `<span style="display:block;box-sizing:border-box;width:22px;height:22px;border-radius:50%;background:${colors.accent};border:3px solid ${colors.label};"></span>`,
  });
}

/** Web only: a draggable pin over OpenStreetMap; the address comes from reverse geocoding. */
export function PlacePicker({
  label,
  initial,
  onConfirm,
  onCancel,
}: {
  label: "Coleta" | "Entrega";
  initial: { lat: number; lng: number } | null;
  onConfirm: (place: Place) => void;
  onCancel: () => void;
}) {
  const { api, accountScope } = useAuth();
  const container = useRef<HTMLDivElement>(null);
  const start = initial ?? SAO_PAULO;
  const [position, setPosition] = useState<Position>(() => start);
  const confirm = useSubmit<PlaceReverseResponse>();
  const lower = label.toLowerCase();
  const mapLabel = label === "Coleta" ? "Mapa para marcar a coleta" : "Mapa para marcar a entrega";

  useEffect(() => {
    if (container.current === null) {
      return;
    }
    const center: [number, number] = [start.lat, start.lng];
    const view = L.map(container.current, { center, zoom: 13 });
    L.tileLayer(TILES, {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
      // The tile policy requires a referrer; only the origin, never the path (public/index.html).
      referrerPolicy: "strict-origin-when-cross-origin",
    }).addTo(view);
    const marker = L.marker(center, { draggable: true, icon: pinIcon() }).addTo(view);
    view.on("click", (event: L.LeafletMouseEvent) => {
      marker.setLatLng(event.latlng);
      setPosition({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    marker.on("dragend", () => {
      const latlng = marker.getLatLng();
      setPosition({ lat: latlng.lat, lng: latlng.lng });
    });
    return () => {
      view.remove();
    };
  }, [start]);

  async function confirmPlace(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await confirm.submit(() => loadApi.reversePlace(api, scope, position));
    if (result?.ok) {
      onConfirm(result.data.place);
    }
  }

  return (
    <View style={{ gap: spacing.sm }}>
      <div
        ref={container}
        role="application"
        aria-label={mapLabel}
        style={{ height: 320, width: "100%", isolation: "isolate" }}
      />
      <Text style={[type.body, { color: colors.label }]}>Arraste o pino até o ponto exato.</Text>
      <FormAlert
        message={confirm.error === null ? null : messageForSignedInAction(confirm.error)}
      />
      <SubmitButton
        label={`Confirmar ${lower}`}
        busyLabel="Confirmando…"
        busy={confirm.busy}
        disabled={confirm.coolingDown}
        onPress={() => void confirmPlace()}
      />
      <SubmitButton
        label="Voltar à busca"
        busyLabel="Voltando…"
        variant="secondary"
        disabled={confirm.busy}
        onPress={onCancel}
      />
    </View>
  );
}
