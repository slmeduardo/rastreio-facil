import { useMemo } from "react";
import { ScrollView, View } from "react-native";
import { colors, FORM_MAX_WIDTH, spacing } from "@/theme";
import { type FormScreenProps, type FormSubmit, FormSubmitContext } from "./form-submit-context";

// form-screen.web.tsx has the same API and wraps the content in a DOM <form>.

/**
 * First child of a form route: scrolls under the header, keeps taps on the button with the
 * keyboard open, and moves the content above the keyboard on iOS (Android resizes on its own).
 */
export function FormScreen({ onSubmit, children }: FormScreenProps) {
  const value = useMemo<FormSubmit>(() => ({ requestSubmit: onSubmit }), [onSubmit]);
  return (
    <FormSubmitContext.Provider value={value}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ padding: spacing.lg }}
      >
        <View
          style={{ width: "100%", maxWidth: FORM_MAX_WIDTH, alignSelf: "center", gap: spacing.md }}
        >
          {children}
        </View>
      </ScrollView>
    </FormSubmitContext.Provider>
  );
}
