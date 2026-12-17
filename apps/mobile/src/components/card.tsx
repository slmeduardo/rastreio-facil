import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";
import { colors, continuousCorners, radius, spacing } from "@/theme";

export const cardStyle: ViewStyle = {
  ...continuousCorners,
  gap: spacing.xs,
  padding: spacing.md,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: colors.separator,
  backgroundColor: colors.surface,
};

/** Groups what belongs together: white, bordered, flat (no shadow) on the ground. */
export function Card({ children, padded = true }: { children: ReactNode; padded?: boolean }) {
  return (
    <View style={[cardStyle, padded ? null : { padding: 0, gap: 0, overflow: "hidden" }]}>
      {children}
    </View>
  );
}
