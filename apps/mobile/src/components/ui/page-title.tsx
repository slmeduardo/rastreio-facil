import { Pressable, Text, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import {
  colors,
  continuousCorners,
  FORM_MAX_WIDTH,
  radius,
  spacing,
  TOUCH_TARGET,
  type,
} from "@/theme";

export type PageTitleProps = {
  title: string;
  subtitle?: string;
  onBack?: () => void;
};

/**
 * The light page header of the shipper's wide website: the title (and, on Início, the account
 * subtitle), with a back button when there is somewhere to go back to. Laid out at the content
 * width, centered like the screens.
 */
export function PageTitle({ title, subtitle, onBack }: PageTitleProps) {
  return (
    <View
      style={{
        backgroundColor: colors.background,
        paddingTop: spacing.lg,
        paddingBottom: spacing.sm,
        paddingHorizontal: spacing.lg,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: FORM_MAX_WIDTH,
          alignSelf: "center",
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
        }}
      >
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Voltar"
            onPress={onBack}
            style={{
              ...continuousCorners,
              width: TOUCH_TARGET,
              height: TOUCH_TARGET,
              borderRadius: radius.md,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.separator,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="back" color={colors.label} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1, minHeight: TOUCH_TARGET - 8, justifyContent: "center" }}>
          <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[type.footnote, { color: colors.secondaryLabel, marginTop: spacing.xxs }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}
