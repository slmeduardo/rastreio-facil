import { Stack, useScrollToTop } from "expo-router";
import { type ReactNode, useContext, useRef } from "react";
import { ScrollView, type ScrollViewInstance } from "react-native";
import { colors, FORM_MAX_WIDTH, spacing } from "@/theme";
import { InTabsContext } from "./in-tabs-context";

/**
 * A page of text without a form: the title (on the web, the tab title) and the content, laid out
 * like `FormScreen` (plan 0017). Inside the tabs the title belongs to the active tab's app bar, so
 * this does not draw `Stack.Title` (the mounted tabs would fight over it).
 */
export function ContentPage({ title, children }: { title: string; children: ReactNode }) {
  const inTabs = useContext(InTabsContext);
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTop(scrollRef);
  return (
    <ScrollView
      ref={scrollRef}
      role="main"
      contentInsetAdjustmentBehavior="automatic"
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={{
        padding: spacing.lg,
        gap: spacing.md,
        width: "100%",
        maxWidth: FORM_MAX_WIDTH,
        alignSelf: "center",
      }}
    >
      {inTabs ? null : <Stack.Title>{title}</Stack.Title>}
      {children}
    </ScrollView>
  );
}
