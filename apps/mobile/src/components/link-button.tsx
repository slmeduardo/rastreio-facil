import { type Href, Link } from "expo-router";
import { useState } from "react";
import { Pressable, Text } from "react-native";
import { type ButtonVariant, buttonLabelStyle, buttonStyle } from "./ui/button";

/**
 * The main action of a screen when it only navigates. The pressed look comes from state, not from
 * a style function: on the web, `Link asChild` renders a Radix `Slot`, which merges the child's
 * `style` by spreading objects, and a function spreads to nothing, so the button lost its style.
 */
export function LinkButton({
  href,
  label,
  variant = "primary",
}: {
  href: Href;
  label: string;
  variant?: ButtonVariant;
}) {
  const [pressed, setPressed] = useState(false);
  return (
    <Link href={href} asChild>
      <Pressable
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        style={buttonStyle(variant, { pressed, off: false })}
      >
        <Text style={buttonLabelStyle(variant)}>{label}</Text>
      </Pressable>
    </Link>
  );
}
