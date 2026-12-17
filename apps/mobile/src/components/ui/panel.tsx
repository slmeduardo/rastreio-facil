import type { ReactNode } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, elevation, radius, spacing } from "@/theme";

export type PanelProps = {
  /** Usually a `Totem` with `placement="attached"`: the panel starts with the numbers. */
  header?: ReactNode;
  children: ReactNode;
  /** Share of the screen the panel may take before it scrolls (the map stays visible above). */
  maxHeight?: `${number}%`;
};

/**
 * The bottom panel over the map. Static for now: dragging between heights comes with
 * react-native-gesture-handler and Reanimated, still waiting for approval (roadmap, part 01).
 */
export function Panel({ header, children, maxHeight = "61%" }: PanelProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        maxHeight,
        backgroundColor: colors.background,
        borderTopLeftRadius: radius.sheet,
        borderTopRightRadius: radius.sheet,
        ...elevation.panel,
      }}
    >
      {header}
      <ScrollView
        contentContainerStyle={{
          gap: spacing.md - 4,
          paddingHorizontal: spacing.md,
          paddingTop: spacing.md - 4,
          paddingBottom: insets.bottom + spacing.md,
        }}
      >
        {children}
      </ScrollView>
    </View>
  );
}
