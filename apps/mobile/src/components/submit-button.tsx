import { ActivityIndicator, Pressable, Text } from "react-native";
import { useFormSubmit } from "./form-submit-context";
import { type ButtonVariant, buttonLabelStyle, buttonLook, buttonStyle } from "./ui/button";

export type SubmitButtonProps = {
  label: string;
  /** Shown while busy ("Entrando…"). */
  busyLabel: string;
  busy?: boolean;
  disabled?: boolean;
  /** Buttons outside a form ("Sair"); inside a `FormScreen` the press submits the form. */
  onPress?: () => void;
  /** An action that cannot be undone ("Excluir conta", plan 0018): the danger color. */
  destructive?: boolean;
  /** `secondary` is outlined: every action that is not the main one of the screen. */
  variant?: "primary" | "secondary";
};

function lookOf(variant: "primary" | "secondary", destructive: boolean): ButtonVariant {
  if (destructive) return variant === "primary" ? "danger" : "outline";
  return variant;
}

export function SubmitButton({
  label,
  busyLabel,
  busy = false,
  disabled = false,
  onPress,
  destructive = false,
  variant = "primary",
}: SubmitButtonProps) {
  const form = useFormSubmit();
  const off = busy || disabled;
  const look = lookOf(variant, destructive);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={() => {
        if (onPress !== undefined) {
          onPress();
        } else {
          form?.requestSubmit();
        }
      }}
      style={({ pressed }) => buttonStyle(look, { pressed, off })}
    >
      {busy ? <ActivityIndicator color={buttonLook(look).content} /> : null}
      <Text style={buttonLabelStyle(look)}>{busy ? busyLabel : label}</Text>
    </Pressable>
  );
}
