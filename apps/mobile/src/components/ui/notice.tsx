import { useEffect } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";
import { colors, continuousCorners, elevation, palette, radius, spacing, type } from "@/theme";

export type NoticeProps = {
  message: string;
  /** Heading above the message ("Código não encontrado ou já usado"), in the title weight. */
  title?: string;
  /**
   * `calm`: normal road situations (no signal, stopped), gray edge, never alarm colors.
   * `success`: delivery proven. `error`: something the person must fix.
   */
  tone?: "calm" | "success" | "error";
  /** Over the map it floats with a soft shadow; among cards it stays flat. */
  floating?: boolean;
  /**
   * Whether the notice is a live region and announces its text by itself (default true). A
   * countdown turns it off so the changing time is not read every second.
   */
  live?: boolean;
  /**
   * Text announced by the screen reader instead of the visible one. `null` announces nothing;
   * omitted announces the title and message when `live` is true.
   */
  announcement?: string | null;
};

const EDGE = { calm: palette.border, success: palette.success, error: palette.danger } as const;

function defaultAnnouncement(title: string | undefined, message: string): string {
  return title === undefined ? message : `${title}. ${message}`;
}

export function Notice({
  message,
  title,
  tone = "calm",
  floating = false,
  live = true,
  announcement,
}: NoticeProps) {
  const spoken =
    announcement !== undefined ? announcement : live ? defaultAnnouncement(title, message) : null;
  useEffect(() => {
    // VoiceOver has no live regions: the "alert" role alone is not read when the text appears.
    if (spoken !== null && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(spoken);
    }
  }, [spoken]);
  return (
    <View
      accessibilityRole={tone === "error" ? "alert" : "text"}
      accessibilityLiveRegion={live ? "polite" : "none"}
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
          gap: spacing.xxs,
        },
        floating ? elevation.floating : null,
      ]}
    >
      {title === undefined ? null : (
        <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
          {title}
        </Text>
      )}
      <Text style={[type.callout, { color: colors.label }]}>{message}</Text>
    </View>
  );
}
