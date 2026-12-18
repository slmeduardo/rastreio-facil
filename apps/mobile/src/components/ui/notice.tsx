import { Text, View } from "react-native";
import { colors, continuousCorners, elevation, palette, radius, spacing, type } from "@/theme";

export type NoticeProps = {
  /** Optional bold heading above the message ("Código não encontrado ou já usado"). */
  title?: string;
  message: string;
  /**
   * `calm`: normal road situations (no signal, stopped), gray edge, never alarm colors.
   * `success`: delivery proven. `error`: something the person must fix.
   */
  tone?: "calm" | "success" | "error";
  /** Over the map it floats with a soft shadow; among cards it stays flat. */
  floating?: boolean;
};

const EDGE = { calm: palette.border, success: palette.success, error: palette.danger } as const;

export function Notice({ title, message, tone = "calm", floating = false }: NoticeProps) {
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : "text"}
      accessibilityLiveRegion="polite"
      style={[
        {
          ...continuousCorners,
          backgroundColor: colors.surface,
          borderRadius: radius.lg,
          borderWidth: floating ? 0 : 1,
          borderColor: colors.separator,
          borderLeftWidth: 4,
          borderLeftColor: EDGE[tone],
          paddingVertical: spacing.md - 4,
          paddingHorizontal: spacing.md - 2,
        },
        floating ? elevation.floating : null,
      ]}
    >
      {title === undefined ? null : (
        <Text style={[type.callout, { color: colors.label, fontWeight: "800" }]}>{title}</Text>
      )}
      <Text style={[type.callout, { color: colors.label }]}>{message}</Text>
    </View>
  );
}
