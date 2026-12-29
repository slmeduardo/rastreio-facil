import { type DriverLoadResult, formatCents } from "@rastreio/shared";
import { Text, View } from "react-native";
import { Card } from "@/components/card";
import { colors, spacing, type } from "@/theme";
import { clockTime, shortDate } from "./date-format";

type ResultView = {
  title: string;
  money?: { value: string; label: string };
  release?: string;
  text?: string;
};

function resultView(result: DriverLoadResult): ResultView {
  if (result.correctedBySupport) {
    return {
      title: "Entrega confirmada pelo suporte",
      money: { value: formatCents(result.rewardCents), label: "seu prêmio" },
      release:
        result.availableAt === undefined ? undefined : `libera ${shortDate(result.availableAt)}`,
    };
  }
  switch (result.outcome) {
    case "completed":
      return {
        title: "Carga concluída",
        money: { value: formatCents(result.rewardCents), label: "seu prêmio" },
        release:
          result.availableAt === undefined ? undefined : `libera ${shortDate(result.availableAt)}`,
        text: result.closedBy === "shipper" ? "O embarcador confirmou a entrega." : undefined,
      };
    case "interrupted":
      return {
        title: "Viagem interrompida",
        money: { value: "R$ 0", label: "nesta carga" },
        text: "Você já pode pegar outra carga.",
      };
    case "unproven_delivery":
      return {
        title: "Entrega não comprovada",
        money: { value: "R$ 0", label: "nesta carga" },
        text: "O canhoto não chegou a tempo. Você já pode pegar outra carga.",
      };
    case "released":
      return {
        title: "Você saiu desta carga",
        text: "O código que você usou não vale mais. Você já pode pegar outra carga.",
      };
    case "cancelled":
      return {
        title: "Carga cancelada",
        text: "O embarcador cancelou esta carga. Você já pode pegar outra.",
      };
    case "low_coverage":
      return {
        title: "Encerrada sem prêmio (regra anterior)",
        text: "Você já pode pegar outra carga.",
      };
    default: {
      const _exhaustive: never = result.outcome;
      return _exhaustive;
    }
  }
}

/** How the last tracked load ended (section 8): outcome, reward, address and end time. */
export function LoadResult({ result }: { result: DriverLoadResult }) {
  const view = resultView(result);
  return (
    <Card>
      <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
        {view.title}
      </Text>
      {view.money === undefined ? null : (
        <View
          style={{
            flexDirection: "row",
            alignItems: "baseline",
            gap: spacing.sm,
            marginTop: spacing.xs,
          }}
        >
          <Text
            selectable
            style={[type.listNumber, { color: colors.label, fontVariant: ["tabular-nums"] }]}
          >
            {view.money.value}
          </Text>
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>{view.money.label}</Text>
        </View>
      )}
      {view.release === undefined ? null : (
        <Text selectable style={[type.callout, { color: colors.label }]}>
          {view.release}
        </Text>
      )}
      {view.text === undefined ? null : (
        <Text selectable style={[type.body, { color: colors.label }]}>
          {view.text}
        </Text>
      )}
      <View style={{ gap: spacing.xxs, marginTop: spacing.xs }}>
        <Text selectable style={[type.callout, { color: colors.label }]}>
          {result.dropoffAddress}
        </Text>
        <Text selectable style={[type.footnote, { color: colors.secondaryLabel }]}>
          {`Encerrada em ${shortDate(result.endedAt)} às ${clockTime(result.endedAt)}`}
        </Text>
      </View>
    </Card>
  );
}
