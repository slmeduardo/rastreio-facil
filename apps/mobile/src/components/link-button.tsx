import { type Href, Link } from "expo-router";
import { Pressable, Text } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";

/** The main action of a screen when it only navigates. */
export function LinkButton({ href, label }: { href: Href; label: string }) {
  return (
    <Link href={href} asChild>
      <Pressable
        style={{
          ...continuousCorners,
          minHeight: 48,
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: spacing.lg,
          borderRadius: radius.md,
          backgroundColor: colors.tint,
        }}
      >
        <Text style={[type.body, { color: colors.onTint, fontWeight: "600" }]}>{label}</Text>
      </Pressable>
    </Link>
  );
}
