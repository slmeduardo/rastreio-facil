import { ActivityIndicator, Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";

/** The first read of a screen: never a blank page. */
export function Loading() {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ flexDirection: "row", justifyContent: "center", gap: spacing.sm }}
    >
      <ActivityIndicator color={colors.tint} />
      <Text style={[type.body, { color: colors.secondaryLabel }]}>Carregando…</Text>
    </View>
  );
}
