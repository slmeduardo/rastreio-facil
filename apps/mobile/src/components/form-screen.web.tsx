import {
  createContext,
  type ReactNode,
  type SubmitEvent,
  useContext,
  useMemo,
  useRef,
} from "react";
import { ScrollView, View } from "react-native";
import { colors, FORM_MAX_WIDTH, spacing } from "@/theme";

// Same API as form-screen.tsx. A real <form> makes Chrome, Safari and Firefox offer to save the
// password: Safari and Firefox watch the `submit` event, which react-native-web never fires.

export type FormSubmit = {
  requestSubmit(): void;
};

const FormSubmitContext = createContext<FormSubmit | null>(null);

export function useFormSubmit(): FormSubmit | null {
  return useContext(FormSubmitContext);
}

export type FormScreenProps = { onSubmit: () => void; children: ReactNode };

export function FormScreen({ onSubmit, children }: FormScreenProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  // `requestSubmit()` fires a real `submit` event (Safari 16+). No hidden submit button: Enter
  // would submit twice; the button and the last field call this instead. A browser without
  // `requestSubmit` (Safari < 16) still logs in, only without the save-password offer.
  const value = useMemo<FormSubmit>(
    () => ({
      requestSubmit: () => {
        const form = formRef.current;
        if (form !== null && typeof form.requestSubmit === "function") {
          form.requestSubmit();
        } else {
          onSubmitRef.current();
        }
      },
    }),
    [],
  );
  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <FormSubmitContext.Provider value={value}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ padding: spacing.lg }}
      >
        <form ref={formRef} noValidate onSubmit={handleSubmit} style={{ display: "contents" }}>
          <View
            style={{
              width: "100%",
              maxWidth: FORM_MAX_WIDTH,
              alignSelf: "center",
              gap: spacing.md,
            }}
          >
            {children}
          </View>
        </form>
      </ScrollView>
    </FormSubmitContext.Provider>
  );
}
