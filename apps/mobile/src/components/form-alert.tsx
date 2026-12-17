import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";
import { colors, type } from "@/theme";

/** General message of a form (error or notice), announced by the screen reader. */
export function FormAlert({ message }: { message: string | null }) {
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
      style={[type.body, { color: colors.danger }]}
    >
      {message}
    </Text>
  );
}
