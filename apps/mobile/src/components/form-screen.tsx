import { createContext, type ReactNode, useContext, useMemo } from "react";
import { ScrollView, View } from "react-native";
import { colors, FORM_MAX_WIDTH, spacing } from "@/theme";

// form-screen.web.tsx has the same API and wraps the content in a DOM <form>.

export type FormSubmit = {
  /** Submits the form: the "Entrar" button and the "go" key of the last field call this. */
  requestSubmit(): void;
};

const FormSubmitContext = createContext<FormSubmit | null>(null);

/** The submit of the enclosing `FormScreen`; `null` outside one. */
export function useFormSubmit(): FormSubmit | null {
  return useContext(FormSubmitContext);
}

export type FormScreenProps = { onSubmit: () => void; children: ReactNode };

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
