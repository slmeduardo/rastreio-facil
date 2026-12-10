import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";
import { colors, continuousCorners, radius, spacing } from "@/theme";

export const cardStyle: ViewStyle = {
  ...continuousCorners,
  gap: spacing.xs,
  padding: spacing.md,
  borderRadius: radius.md,
  borderWidth: 1,
  borderColor: colors.separator,
};

/** Groups what belongs together. */
export function Card({ children }: { children: ReactNode }) {
  return <View style={cardStyle}>{children}</View>;
}
