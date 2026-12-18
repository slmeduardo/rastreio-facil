import type { LoadTracking } from "@rastreio/shared";
import { Text } from "react-native";
import { colors, type } from "@/theme";

/** The map is web only (tracking-map.web.tsx). */
export function TrackingMap(_props: { points: LoadTracking["points"]; height?: number }) {
  return (
    <Text style={[type.footnote, { color: colors.label }]}>
      O mapa do trajeto está disponível na versão web.
    </Text>
  );
}
