import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, spacing, TOUCH_TARGET, type } from "@/theme";

export type TabBarPreviewProps = {
  tabs: readonly string[];
  active: number;
  onChange?: (index: number) => void;
};

/**
 * The look of the tab bar: graphite with an amber marker on the active tab. Part 02 applies it to
 * the real navigator (native tabs); this one only exists for the design-system gallery.
 */
export function TabBarPreview({ tabs, active, onChange }: TabBarPreviewProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={{ flexDirection: "row", backgroundColor: colors.chrome, paddingBottom: insets.bottom }}
    >
      {tabs.map((tab, index) => {
        const on = index === active;
        return (
          <Pressable
            key={tab}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange?.(index)}
            style={{
              flex: 1,
              minHeight: TOUCH_TARGET + 6,
              alignItems: "center",
              justifyContent: "center",
              borderTopWidth: 3,
              borderTopColor: on ? colors.signal : "transparent",
              paddingVertical: spacing.xs,
            }}
          >
            <Text
              style={[
                type.caption,
                {
                  color: on ? colors.onChrome : colors.onChromeMuted,
                  fontWeight: on ? "700" : "500",
                },
              ]}
            >
              {tab}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
