import { type Href, Link } from "expo-router";
import { Pressable, Text } from "react-native";
import { type ButtonVariant, buttonLabelStyle, buttonStyle } from "./ui/button";

/** The main action of a screen when it only navigates. */
export function LinkButton({
  href,
  label,
  variant = "primary",
}: {
  href: Href;
  label: string;
  variant?: ButtonVariant;
}) {
  return (
    <Link href={href} asChild>
      <Pressable style={({ pressed }) => buttonStyle(variant, { pressed, off: false })}>
        <Text style={buttonLabelStyle(variant)}>{label}</Text>
      </Pressable>
    </Link>
  );
}
