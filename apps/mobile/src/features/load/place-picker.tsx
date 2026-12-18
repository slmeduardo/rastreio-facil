import type { Place } from "@rastreio/shared";

/** Marking a point on the map is web only (place-picker.web.tsx). */
export function PlacePicker(_props: {
  label: "Coleta" | "Entrega";
  initial: { lat: number; lng: number } | null;
  onConfirm: (place: Place) => void;
  onCancel: () => void;
}) {
  return null;
}
