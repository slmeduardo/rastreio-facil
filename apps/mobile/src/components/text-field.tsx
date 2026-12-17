import { type Ref, useState } from "react";
import {
  Platform,
  Pressable,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
} from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";

/** Props the password lock fixes: never overridden by the screen. */
type LockedByPassword = "secureTextEntry" | "autoCorrect" | "autoCapitalize" | "spellCheck";

export type TextFieldProps = Omit<
  TextInputProps,
  LockedByPassword | "editable" | "accessibilityLabel" | "accessibilityHint" | "style"
> & {
  /** Visible label, also announced by the screen reader. */
  label: string;
  /** Shown under the field and repeated in its hint for the screen reader. */
  error?: string;
  /** Help under the field ("De 8 a 128 caracteres."), also in its hint; the error replaces it. */
  description?: string;
  disabled?: boolean;
  /** Password field: hidden, with a "Mostrar senha" button, and never learned by the keyboard. */
  secureToggle?: boolean;
  autoCorrect?: boolean;
  autoCapitalize?: TextInputProps["autoCapitalize"];
  ref?: Ref<TextInputInstance>;
};

export function TextField({
  label,
  error,
  description,
  disabled = false,
  secureToggle = false,
  autoCorrect,
  autoCapitalize,
  ref,
  keyboardType,
  ...inputProps
}: TextFieldProps) {
  const [revealed, setRevealed] = useState(false);
  // Shown or not, a password never goes to the predictive keyboard nor the browser spell checker.
  const lock = secureToggle
    ? {
        secureTextEntry: !revealed,
        autoCorrect: false,
        autoCapitalize: "none" as const,
        spellCheck: false,
        // Some Android keyboards ignore "no suggestions" on a plain visible field.
        keyboardType:
          revealed && Platform.OS === "android" ? ("visible-password" as const) : keyboardType,
      }
    : { autoCorrect, autoCapitalize, keyboardType };
  const toggleLabel = revealed ? "Ocultar senha" : "Mostrar senha";
  const hint = error ?? description;

  return (
    <View style={{ gap: spacing.xs }}>
      {/* The toggle sits on the label row: on the web, Tab reaches it before the field. */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={[type.footnote, { color: colors.secondaryLabel, fontWeight: "600" }]}>
          {label}
        </Text>
        {secureToggle ? (
          <Pressable
            onPress={() => setRevealed((current) => !current)}
            accessibilityRole="button"
            accessibilityLabel={toggleLabel}
            hitSlop={spacing.md}
          >
            <Text style={[type.footnote, { color: colors.tint }]}>{toggleLabel}</Text>
          </Pressable>
        ) : null}
      </View>
      <TextInput
        {...inputProps}
        {...lock}
        ref={ref}
        editable={!disabled}
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={colors.secondaryLabel}
        style={[
          type.body,
          continuousCorners,
          {
            minHeight: 48,
            paddingHorizontal: spacing.md,
            borderRadius: radius.md,
            borderWidth: 1,
            borderColor: error === undefined ? colors.fieldBorder : colors.danger,
            backgroundColor: colors.fieldBackground,
            color: colors.label,
          },
        ]}
      />
      {hint === undefined ? null : (
        <Text
          selectable
          style={[
            type.footnote,
            { color: error === undefined ? colors.secondaryLabel : colors.danger },
          ]}
        >
          {hint}
        </Text>
      )}
    </View>
  );
}
