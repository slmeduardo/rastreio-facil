import { Children, isValidElement, type ReactNode, type Ref } from "react";
import {
  Pressable,
  type PressableInstance,
  type PressableProps,
  type StyleProp,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing, type } from "@/theme";
import { Icon, type IconName } from "./icon";

export type TabBarProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /**
   * Optional visual order of the `TabTrigger` children, by their `name` prop. The navigator
   * declares its routes in the child order; the bar can show them in the role's order.
   */
  order?: readonly string[];
};

function childName(child: ReactNode): string | undefined {
  return isValidElement<{ name?: string }>(child) ? child.props.name : undefined;
}

/** The graphite bar with the amber marker on the active tab, over the bottom safe area. */
export function TabBar({ children, style, order }: TabBarProps) {
  const insets = useSafeAreaInsets();
  let content = children;
  if (order !== undefined) {
    const rank = new Map(order.map((name, index) => [name, index] as const));
    content = [...Children.toArray(children)].sort((a, b) => {
      const rankA = rank.get(childName(a) ?? "") ?? order.length;
      const rankB = rank.get(childName(b) ?? "") ?? order.length;
      return rankA - rankB;
    });
  }
  return (
    <View
      accessibilityRole="tablist"
      style={[
        {
          flexDirection: "row",
          backgroundColor: colors.chrome,
          paddingBottom: insets.bottom,
        },
        style,
      ]}
    >
      {content}
    </View>
  );
}

export type TabBarButtonProps = Omit<
  PressableProps,
  "children" | "onLongPress" | "onPress" | "style"
> & {
  icon: IconName;
  label: string;
  isFocused?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<PressableInstance>;
};

/** One tab: icon over the label, amber marker on top when focused. */
export function TabBarButton({
  icon,
  label,
  isFocused = false,
  onPress,
  onLongPress,
  style,
  ref,
  ...rest
}: TabBarButtonProps) {
  const tint = isFocused ? colors.onChrome : colors.onChromeMuted;
  return (
    <Pressable
      ref={ref}
      accessibilityRole="tab"
      aria-selected={isFocused}
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      {...rest}
      style={[
        style,
        {
          flex: 1,
          minHeight: 56,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          gap: spacing.xxs,
          borderTopWidth: 3,
          borderTopColor: isFocused ? colors.signal : "transparent",
          paddingVertical: spacing.xs,
        },
      ]}
    >
      <Icon name={icon} color={tint} />
      <Text
        style={[
          type.caption,
          {
            color: tint,
            fontWeight: isFocused ? "700" : "500",
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}
