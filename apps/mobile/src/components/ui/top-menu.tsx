import { type KeyDownEvent, Platform, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  colors,
  continuousCorners,
  radius,
  STRIPE_WIDTH,
  spacing,
  TOUCH_TARGET,
  type,
} from "@/theme";

export type TopMenuItem = {
  key: string;
  label: string;
  current: boolean;
  onPress: () => void;
};

export type TopMenuProps = {
  brand: string;
  items: TopMenuItem[];
  action: { label: string; onPress: () => void };
};

/**
 * Web only: a link without an `href` is drawn as `<div role="link" tabindex="0">`, and
 * react-native-web does not press it on Enter. `preventDefault` keeps the key from doing anything
 * else once the link has been activated.
 */
function enterKeyHandler(action: () => void): ((event: KeyDownEvent) => void) | undefined {
  if (Platform.OS !== "web") {
    return undefined;
  }
  return (event) => {
    if (event.nativeEvent.key !== "Enter") {
      return;
    }
    event.preventDefault();
    action();
  };
}

/**
 * The shipper's wide website menu: a graphite bar with the amber fascia stripe, a brand on the
 * left, the section links, the amber primary action before the last section and the current
 * section marked with `aria-current="page"` (spec 02).
 */
export function TopMenu({ brand, items, action }: TopMenuProps) {
  const insets = useSafeAreaInsets();
  const trailing = items.length > 0 ? items[items.length - 1] : undefined;
  const leading = trailing === undefined ? items : items.slice(0, -1);

  const linkStyle = (current: boolean) => ({
    ...continuousCorners,
    minHeight: TOUCH_TARGET,
    justifyContent: "center" as const,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 3,
    borderBottomColor: current ? colors.signal : "transparent",
  });

  const renderItem = (item: TopMenuItem) => (
    <Pressable
      key={item.key}
      accessibilityRole="link"
      accessibilityLabel={item.label}
      aria-current={item.current ? "page" : undefined}
      onPress={item.onPress}
      onKeyDown={enterKeyHandler(item.onPress)}
      style={linkStyle(item.current)}
    >
      <Text
        style={[
          type.callout,
          {
            color: item.current ? colors.onChrome : colors.onChromeMuted,
            fontWeight: item.current ? "700" : "500",
          },
        ]}
      >
        {item.label}
      </Text>
    </Pressable>
  );

  return (
    <View
      accessibilityRole="navigation"
      style={{
        backgroundColor: colors.chrome,
        paddingTop: insets.top + spacing.sm,
        paddingBottom: spacing.sm,
        paddingHorizontal: spacing.md,
        borderBottomWidth: STRIPE_WIDTH,
        borderBottomColor: colors.signal,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          minHeight: TOUCH_TARGET,
        }}
      >
        <Text
          style={[
            type.headline,
            { color: colors.onChrome, fontWeight: "800", marginRight: spacing.sm },
          ]}
          numberOfLines={1}
        >
          {brand}
        </Text>
        {leading.map(renderItem)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.label}
          onPress={action.onPress}
          style={{
            ...continuousCorners,
            marginLeft: "auto",
            minHeight: TOUCH_TARGET,
            paddingHorizontal: spacing.md,
            borderRadius: radius.md,
            backgroundColor: colors.signal,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={[type.callout, { color: colors.chrome, fontWeight: "700" }]}>
            {action.label}
          </Text>
        </Pressable>
        {trailing === undefined ? null : renderItem(trailing)}
      </View>
    </View>
  );
}
