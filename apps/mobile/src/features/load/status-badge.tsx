import type { Load } from "@rastreio/shared";
import { Text, View } from "react-native";
import { colors, radius, spacing, type } from "@/theme";
import { loadStatusLabel } from "./load-status";

/** The situation of a load. The text says it; the border color only helps. */
export function StatusBadge({
  load,
}: {
  load: Pick<Load, "status" | "outcome" | "shipperClosedAt">;
}) {
  const ended = load.status === "closed" || load.status === "payment_expired";
  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: ended ? colors.separator : colors.tint,
      }}
    >
      <Text style={[type.footnote, { color: colors.label, fontWeight: "600" }]}>
        {loadStatusLabel(load)}
      </Text>
    </View>
  );
}
