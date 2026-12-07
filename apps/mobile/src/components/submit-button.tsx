import { ActivityIndicator, Pressable, Text } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";
import { useFormSubmit } from "./form-submit-context";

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
};

export function SubmitButton({
  label,
  busyLabel,
  busy = false,
  disabled = false,
  onPress,
  destructive = false,
}: SubmitButtonProps) {
  const form = useFormSubmit();
  const off = busy || disabled;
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
      style={({ pressed }) => [
        continuousCorners,
        {
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: spacing.sm,
          paddingHorizontal: spacing.lg,
          borderRadius: radius.md,
          backgroundColor: destructive ? colors.danger : colors.tint,
          opacity: off ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      {busy ? <ActivityIndicator color={colors.onTint} /> : null}
      <Text style={[type.body, { color: colors.onTint, fontWeight: "600" }]}>
        {busy ? busyLabel : label}
      </Text>
    </Pressable>
  );
}
