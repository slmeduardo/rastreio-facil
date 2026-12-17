import type { Load } from "@rastreio/shared";
import { Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";

// Not the words of the status, so the title of the screen is never repeated.
const STEPS = ["Pagamento", "Motorista", "Viagem", "Entrega"] as const;

/** How many steps are done; `null` when the load ended off this path. */
function doneSteps({ status, outcome }: Pick<Load, "status" | "outcome">): number | null {
  switch (status) {
    case "awaiting_payment":
      return 0;
    case "paid":
      return 1;
    case "linked":
      return 2;
    case "tracking":
      return 2;
    case "closed":
      return outcome === "completed" ? STEPS.length : null;
    case "payment_expired":
      return null;
  }
}

const HINT: Partial<Record<Load["status"], string>> = {
  awaiting_payment: "Pague o Pix para receber o código do motorista.",
  payment_expired: "O Pix venceu. Crie uma nova carga.",
  paid: "Envie o código ao motorista.",
  linked: "Aguardando o motorista iniciar o rastreio.",
  tracking: "Acompanhe a posição do motorista no mapa.",
};

/** Where the load is and what happens next. */
export function LoadProgress({ load }: { load: Load }) {
  const done = doneSteps(load);
  const codeless = load.status === "paid" && load.code === null;
  const hint = load.shipperClosedAt === undefined && !codeless ? HINT[load.status] : undefined;
  return (
    <View style={{ gap: spacing.sm }}>
      {done === null ? null : (
        <View
          accessible
          accessibilityLabel={`Etapas concluídas: ${done} de ${STEPS.length}`}
          style={{ flexDirection: "row", gap: spacing.xs }}
        >
          {STEPS.map((step, index) => (
            <View key={step} style={{ flex: 1, gap: spacing.xs }}>
              <View
                style={{
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: index < done ? colors.tint : colors.separator,
                }}
              />
              <Text
                style={[
                  type.footnote,
                  { color: index < done ? colors.label : colors.secondaryLabel },
                ]}
              >
                {step}
              </Text>
            </View>
          ))}
        </View>
      )}
      {hint === undefined ? null : (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>{hint}</Text>
      )}
    </View>
  );
}
