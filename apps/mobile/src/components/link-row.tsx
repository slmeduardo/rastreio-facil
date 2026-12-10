import { type Href, Link } from "expo-router";
import { Pressable, Text } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";

/** A menu entry with a comfortable touch target. */
export function LinkRow({
  href,
  label,
  destructive = false,
}: {
  href: Href;
  label: string;
  destructive?: boolean;
}) {
  // A flat style object: `asChild` does not take a style function.
  return (
    <Link href={href} asChild>
      <Pressable
        style={{
          ...continuousCorners,
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: spacing.md,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.separator,
        }}
      >
        <Text style={[type.body, { color: destructive ? colors.danger : colors.label }]}>
          {label}
        </Text>
        <Text aria-hidden style={[type.body, { color: colors.secondaryLabel }]}>
          ›
        </Text>
      </Pressable>
    </Link>
  );
}
