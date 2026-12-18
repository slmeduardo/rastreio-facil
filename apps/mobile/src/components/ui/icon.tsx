import { View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";

export const ICON_NAMES = ["home", "wallet", "user", "list", "back"] as const;
export type IconName = (typeof ICON_NAMES)[number];

export type IconProps = {
  name: IconName;
  size?: number;
  color: string;
};

/**
 * The prototype icons, drawn with SVG. Decorative: hidden from the accessibility tree by the
 * wrapping View, whose `aria-hidden` works on iOS, Android and the web (the SVG on the web would
 * pass the native-only props to the DOM).
 */
export function Icon({ name, size = 22, color }: IconProps) {
  const stroke = {
    fill: "none",
    stroke: color,
    strokeWidth: 2.2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;

  return (
    <View aria-hidden style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        {name === "home" ? <Path d="M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z" fill={color} /> : null}
        {name === "wallet" ? (
          <>
            <Rect x="3" y="6" width="18" height="13" rx="2" {...stroke} />
            <Path d="M3 10h18M16 14.5h2" {...stroke} />
          </>
        ) : null}
        {name === "user" ? (
          <>
            <Circle cx="12" cy="8" r="4.5" fill={color} />
            <Path d="M3.5 21c1.4-4.3 4.6-6.5 8.5-6.5s7.1 2.2 8.5 6.5z" fill={color} />
          </>
        ) : null}
        {name === "list" ? (
          <Path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" {...stroke} />
        ) : null}
        {name === "back" ? <Path d="M19 12H5M11 6l-6 6 6 6" {...stroke} /> : null}
      </Svg>
    </View>
  );
}
