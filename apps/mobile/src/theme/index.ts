import type { TextStyle, ViewStyle } from "react-native";
import { fonts } from "./fonts";
import { palette } from "./palette";

export { useAppFonts } from "./fonts";
export { palette } from "./palette";

// Semantic names used by the screens. They all point at the "Luz de Posto" palette (DESIGN.md).
// Amber never colors text on a light ground: the accent pair below is for filled surfaces only.
export const colors = {
  label: palette.graphite,
  secondaryLabel: palette.muted,
  separator: palette.line,
  background: palette.ground,
  surface: palette.surface,
  fieldBorder: palette.border,
  fieldBackground: palette.surface,
  /** Links, focus and selection on a light ground. */
  tint: palette.graphite,
  onTint: palette.white,
  /** The one primary button of a screen: amber fill, graphite text. */
  accent: palette.amber,
  onAccent: palette.graphite,
  /** Chrome: app bar, totem, tab bar. */
  chrome: palette.graphite,
  chromeDivider: palette.graphiteLight,
  onChrome: palette.white,
  onChromeMuted: palette.fog,
  /** Live numbers on the chrome. */
  signal: palette.amber,
  danger: palette.danger,
  success: palette.success,
} as const;

/** 4 pt base. */
export const spacing = { xxs: 2, xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const radius = { sm: 5, md: 10, lg: 12, xl: 16, sheet: 20 } as const;

/** Spread with a radius: continuous corners on iOS. */
export const continuousCorners = { borderCurve: "continuous" } as const;

/** The fascia stripe under the app bar. */
export const STRIPE_WIDTH = 5;

/** Minimum touch target: 44 pt on iOS, 48 dp on Android; 48 on both keeps it simple. */
export const TOUCH_TARGET = 48;

export const type = {
  title: { fontSize: 24, fontWeight: "800" },
  headline: { fontSize: 19, fontWeight: "800" },
  route: { fontSize: 17, fontWeight: "700" },
  body: { fontSize: 17 },
  callout: { fontSize: 15 },
  footnote: { fontSize: 13 },
  caption: { fontSize: 12 },
  /** The 12-character load code: always at the top of its card. */
  code: { fontSize: 12, fontWeight: "700", letterSpacing: 1.2 },
  /** Totem numbers (km, ETA, coverage, money). */
  totem: { fontFamily: fonts.numBold, fontSize: 34, lineHeight: 38 },
  /** The main number of a load in a list. */
  listNumber: { fontFamily: fonts.numBold, fontSize: 28, lineHeight: 30 },
  /** The load code in chips. */
  codeChip: { fontFamily: fonts.numBold, fontSize: 28, letterSpacing: 2 },
} as const satisfies Record<string, TextStyle>;

/** Only what floats over the map gets a soft, diffuse shadow; never a hard offset. */
export const elevation = {
  floating: {
    shadowColor: palette.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  panel: {
    shadowColor: palette.shadow,
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: -6 },
    elevation: 12,
  },
} as const satisfies Record<string, ViewStyle>;

/** In the office browser the form does not stretch across the whole screen. */
export const FORM_MAX_WIDTH = 420;

/** A page to read in the office browser (a load's detail): wider than a form, still a column. */
export const PAGE_MAX_WIDTH = 720;
