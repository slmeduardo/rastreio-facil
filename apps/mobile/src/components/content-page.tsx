import { Stack } from "expo-router";
import type { ReactNode } from "react";
import { ScrollView } from "react-native";
import { colors, FORM_MAX_WIDTH, spacing } from "@/theme";

/**
 * A page of text without a form: the title (on the web, the tab title) and the content, laid out
 * like `FormScreen` (plan 0017).
 */
export function ContentPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <ScrollView
      role="main"
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{
        padding: spacing.lg,
        gap: spacing.md,
        width: "100%",
        maxWidth: FORM_MAX_WIDTH,
        alignSelf: "center",
      }}
    >
      <Stack.Title>{title}</Stack.Title>
      {children}
    </ScrollView>
  );
}
