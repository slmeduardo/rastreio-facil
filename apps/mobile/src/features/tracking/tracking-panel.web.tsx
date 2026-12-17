import type { DriverActiveLoad } from "@rastreio/shared";
import { Text } from "react-native";
import { colors, type } from "@/theme";

/** The web never collects location: tracking is started in the app. */
export function TrackingPanel({ answer }: { answer: DriverActiveLoad | null; reload(): void }) {
  return answer?.load && answer.load.shipperClosedAt === undefined ? (
    <Text style={[type.body, { color: colors.label }]}>
      O rastreio desta carga é feito pelo aplicativo no celular.
    </Text>
  ) : null;
}
