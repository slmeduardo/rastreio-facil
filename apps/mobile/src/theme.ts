import { Color } from "expo-router";
import { type ColorValue, Platform } from "react-native";

// Only the tokens the screens repeat; becomes src/theme/ when a class needs its own file. Native
// colors follow the system light/dark theme; the web gets the light hex values.

function platformColor(ios: ColorValue, android: ColorValue, web: string): ColorValue {
  return Platform.select({ ios, android, default: web });
}

export const colors = {
  label: platformColor(Color.ios.label, Color.android.dynamic.onSurface, "#000000"),
  secondaryLabel: platformColor(
    Color.ios.secondaryLabel,
    Color.android.dynamic.onSurfaceVariant,
    "#3c3c43",
  ),
  separator: platformColor(Color.ios.separator, Color.android.dynamic.outlineVariant, "#c6c6c8"),
  background: platformColor(Color.ios.systemBackground, Color.android.dynamic.surface, "#ffffff"),
  // At least 3:1 on the background, so the edge of a field is visible.
  fieldBorder: platformColor(Color.ios.systemGray, Color.android.dynamic.outline, "#86868b"),
  fieldBackground: platformColor(
    Color.ios.secondarySystemBackground,
    Color.android.dynamic.surfaceContainerHighest,
    "#f2f2f7",
  ),
  tint: platformColor(Color.ios.systemBlue, Color.android.dynamic.primary, "#0062cc"),
  onTint: platformColor("#ffffff", Color.android.dynamic.onPrimary, "#ffffff"),
  danger: platformColor(Color.ios.systemRed, Color.android.dynamic.error, "#d70015"),
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const radius = { md: 10 } as const;

/** Spread with `radius.md`: continuous corners on iOS. */
export const continuousCorners = { borderCurve: "continuous" } as const;

export const type = {
  title: { fontSize: 28, fontWeight: "700" },
  body: { fontSize: 17 },
  footnote: { fontSize: 13 },
} as const;

/** In the office browser the form does not stretch across the whole screen. */
export const FORM_MAX_WIDTH = 420;
