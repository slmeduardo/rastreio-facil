import { type DriverLoadResult, formatCents } from "@rastreio/shared";
import { Text } from "react-native";
import { colors, type } from "@/theme";

function outcomeText(result: DriverLoadResult): string {
  switch (result.outcome) {
    case "completed":
      return `concluída. Prêmio: ${formatCents(result.rewardCents)}`;
    case "interrupted":
      return "viagem interrompida, sem prêmio";
    case "unproven_delivery":
      return "entrega não comprovada, sem prêmio";
    case "low_coverage":
      return "encerrada sem prêmio";
    case "released":
      return "o embarcador trocou de motorista";
    case "cancelled":
      return "cancelada pelo embarcador";
    default: {
      const _exhaustive: never = result.outcome;
      return _exhaustive;
    }
  }
}

/** How the last tracked load ended (section 8). The full result screen arrives in part 05, stage 4. */
export function LastResult({ result }: { result: DriverLoadResult }) {
  const text = `Última carga (${result.dropoffAddress}): ${outcomeText(result)}`;
  return (
    <Text selectable style={[type.body, { color: colors.label }]}>
      {text}
    </Text>
  );
}
