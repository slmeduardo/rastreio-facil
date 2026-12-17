import type { Ref } from "react";
import type { TextInputInstance } from "react-native";
import { useFormSubmit } from "./form-submit-context";
import { TextField, type TextFieldProps } from "./text-field";

export type PasswordFieldProps = Omit<
  TextFieldProps,
  "secureToggle" | "returnKeyType" | "onSubmitEditing"
> & { ref: Ref<TextInputInstance> };

/**
 * The last field of a form (login, signup, the new password of plan 0015): hidden with a "Mostrar
 * senha" button, and "go" on the keyboard submits the enclosing form (a real submit on the web).
 */
export function PasswordField(props: PasswordFieldProps) {
  const form = useFormSubmit();
  return (
    <TextField
      {...props}
      secureToggle
      returnKeyType="go"
      onSubmitEditing={() => form?.requestSubmit()}
    />
  );
}
