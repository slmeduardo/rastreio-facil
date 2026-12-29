import type { Load, LoadTimelineEvent } from "@rastreio/shared";
import { Text, View } from "react-native";
import { Card } from "@/components/card";
import { colors, spacing, type } from "@/theme";
import { loadStatusLabel } from "./load-status";

export const TIMELINE_LABELS: Record<Exclude<LoadTimelineEvent["kind"], "closed">, string> = {
  created: "Carga criada",
  paid: "Pagamento confirmado",
  driver_linked: "Motorista vinculado",
  driver_released: "Motorista saiu da carga",
  address_edited: "Endereço corrigido",
  tracking_started: "Rastreio iniciado",
  shipper_closed: "Encerrada por você",
  receipt_sent: "Canhoto enviado",
  outcome_corrected: "Entrega confirmada pelo suporte",
};

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** The load's events in the order the API sends them (spec 04, "Linha do tempo"). */
export function LoadTimeline({ load }: { load: Load }) {
  const events = load.timeline;
  if (events.length === 0) {
    return null;
  }
  return (
    <View style={{ gap: spacing.sm }}>
      <Text
        accessibilityRole="header"
        aria-level={2}
        style={[type.headline, { color: colors.label }]}
      >
        Linha do tempo
      </Text>
      <Card>
        <View accessibilityRole="list">
          {events.map((event, index) => {
            const label =
              event.kind === "closed" ? loadStatusLabel(load) : TIMELINE_LABELS[event.kind];
            const last = index === events.length - 1;
            return (
              <View
                key={`${event.kind}-${event.at}`}
                accessibilityRole="listitem"
                style={{ flexDirection: "row", gap: spacing.sm }}
              >
                <View style={{ width: 12, alignItems: "center" }}>
                  <View
                    style={{
                      width: 1,
                      height: spacing.xs,
                      backgroundColor: index === 0 ? "transparent" : colors.separator,
                    }}
                  />
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: colors.label,
                    }}
                  />
                  {last ? null : (
                    <View style={{ width: 1, flex: 1, backgroundColor: colors.separator }} />
                  )}
                </View>
                <View
                  style={{
                    flex: 1,
                    gap: spacing.xxs,
                    paddingBottom: last ? 0 : spacing.md,
                  }}
                >
                  <Text style={[type.callout, { color: colors.label, fontWeight: "700" }]}>
                    {label}
                  </Text>
                  <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
                    {formatDateTime(event.at)}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      </Card>
    </View>
  );
}
