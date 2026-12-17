import { Text, View } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";

/** "k7pm4qxr9twd" → ["K7PM", "4QXR", "9TWD"]: groups of four, upper case, spaces ignored. */
export function codeGroups(code: string): string[] {
  const clean = code.replace(/\s+/g, "").toUpperCase();
  const groups: string[] = [];
  for (let i = 0; i < clean.length; i += 4) groups.push(clean.slice(i, i + 4));
  return groups;
}

export type CodeChipsProps = {
  code: string;
  /** `light`: graphite chips on the ground; `chrome`: amber outlined chips inside a totem. */
  tone?: "light" | "chrome";
};

/** The load code, read aloud letter by letter by screen readers. */
export function CodeChips({ code, tone = "light" }: CodeChipsProps) {
  const groups = codeGroups(code);
  const chrome = tone === "chrome";
  return (
    <View
      accessible
      accessibilityLabel={`Código ${groups.join(" ").split("").join(" ")}`}
      style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}
    >
      {groups.map((group, index) => (
        <View
          // biome-ignore lint/suspicious/noArrayIndexKey: groups can repeat; their order is the identity
          key={index}
          style={{
            ...continuousCorners,
            borderRadius: radius.md - 2,
            paddingHorizontal: spacing.md - 4,
            paddingVertical: spacing.xxs,
            backgroundColor: chrome ? "transparent" : colors.chrome,
            borderWidth: chrome ? 1.5 : 0,
            borderColor: colors.chromeDivider,
          }}
        >
          <Text style={[type.codeChip, { color: chrome ? colors.signal : colors.onChrome }]}>
            {group}
          </Text>
        </View>
      ))}
    </View>
  );
}
