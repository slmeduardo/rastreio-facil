import { Pressable, Text, View } from "react-native";
import { Icon } from "@/components/ui/icon";
import {
  colors,
  continuousCorners,
  FORM_MAX_WIDTH,
  PAGE_MAX_WIDTH,
  radius,
  spacing,
  TOUCH_TARGET,
  type,
} from "@/theme";

export type PageTitleProps = {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  /**
   * The width of the screen below, so the title starts where its content starts: `form` (420 px,
   * centered), `page` (720 px, centered) or `full` (the whole width: the list beside the load, the
   * new load beside its map).
   */
  layout?: "form" | "page" | "full";
};

const MAX_WIDTH = { form: FORM_MAX_WIDTH, page: PAGE_MAX_WIDTH, full: undefined } as const;

/**
 * The light page header of the shipper's wide website: the title (and, on Início, the account
 * subtitle), with a back button when there is somewhere to go back to. Laid out at the content
 * width, aligned with the screen below.
 */
export function PageTitle({ title, subtitle, onBack, layout = "form" }: PageTitleProps) {
  return (
    <View style={{ backgroundColor: colors.background }}>
      <View
        style={{
          width: "100%",
          maxWidth: MAX_WIDTH[layout],
          alignSelf: "center",
          paddingTop: spacing.lg,
          paddingBottom: spacing.sm,
          paddingHorizontal: layout === "full" ? spacing.md : spacing.lg,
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
