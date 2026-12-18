import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon } from "@/components/ui/icon";
import {
  colors,
  continuousCorners,
  radius,
  STRIPE_WIDTH,
  spacing,
  TOUCH_TARGET,
  type,
} from "@/theme";

export type AppBarProps = {
  /** The route of a load ("São Paulo → Curitiba") or the screen name. */
  title: string;
  /** Under the title: the load code, or a short context line. */
  subtitle?: string;
  /** Shows the back button. */
  onBack?: () => void;
  /** Right side: a short status or one icon button. */
  trailing?: ReactNode;
  /** Below the title row, still on the graphite: a search field, the code input. */
  children?: ReactNode;
};

/**
 * The canopy: a graphite bar with the amber fascia stripe, on every screen (DESIGN.md, "Luz de
 * Posto"). It owns the top safe area, so the status bar sits on graphite.
 */
export function AppBar({ title, subtitle, onBack, trailing, children }: AppBarProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        backgroundColor: colors.chrome,
        paddingTop: insets.top + spacing.sm,
        paddingBottom: spacing.md - spacing.xs,
        paddingHorizontal: spacing.md,
        borderBottomWidth: STRIPE_WIDTH,
        borderBottomColor: colors.signal,
        gap: spacing.md - spacing.xs,
      }}
    >
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm + 2, minHeight: 40 }}
      >
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            onPress={onBack}
            hitSlop={4}
            style={({ pressed }) => ({
              ...continuousCorners,
              width: 40,
              height: 40,
              borderRadius: radius.md,
              backgroundColor: colors.chromeDivider,
              alignItems: "center",
              justifyContent: "center",
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Icon name="back" color={colors.onChrome} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1, minHeight: TOUCH_TARGET - 8, justifyContent: "center" }}>
          {/* The heading is the title, not the bar: an accessible bar would hide its back button. */}
          <Text
            accessibilityRole="header"
            style={[type.headline, { color: colors.onChrome }]}
            numberOfLines={1}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              style={[type.code, { color: colors.onChromeMuted, marginTop: 1 }]}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {trailing}
      </View>
      {children}
    </View>
  );
}
