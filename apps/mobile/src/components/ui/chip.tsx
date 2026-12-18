import { Text, View } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";

export type ChipTone = "pending" | "ok" | "live";

export type ChipProps = {
  label: string;
  tone: ChipTone;
};

const LOOKS: Record<ChipTone, { background: string; border: string; content: string }> = {
  pending: {
    background: colors.background,
    border: colors.separator,
    content: colors.secondaryLabel,
  },
  ok: {
    background: colors.success,
    border: colors.success,
    content: colors.onTint,
  },
  live: {
    background: colors.accent,
    border: colors.accent,
    content: colors.onAccent,
  },
};

/** Status marker (DESIGN.md): flat, 5 px corners, visible text read by screen readers, no action. */
export function Chip({ label, tone }: ChipProps) {
  const look = LOOKS[tone];
  return (
    <View
      style={{
        ...continuousCorners,
        alignSelf: "flex-start",
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xxs,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: look.border,
        backgroundColor: look.background,
      }}
    >
      <Text style={[type.caption, { color: look.content, fontWeight: "700" }]}>{label}</Text>
    </View>
  );
}
