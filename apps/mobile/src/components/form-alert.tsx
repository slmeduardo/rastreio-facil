import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";
import { colors, type } from "@/theme";

/**
 * General message of a form, announced by the screen reader: an error (`tone="error"`, the
 * default) or a notice (`tone="info"`, plan 0016), with the same role and announcement.
 */
export function FormAlert({
  message,
  tone = "error",
}: {
  message: string | null;
  tone?: "error" | "info";
}) {
  useEffect(() => {
    // VoiceOver has no live regions: the "alert" role alone is not read when the text appears.
    if (message !== null && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(message);
    }
  }, [message]);
  if (message === null) {
    return null;
  }
  return (
    <Text
      selectable
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[type.body, { color: tone === "info" ? colors.label : colors.danger }]}
    >
      {message}
    </Text>
  );
}
