import type { Ref } from "react";
import { Pressable, type PressableInstance, Text, View } from "react-native";
import { colors, spacing, type } from "@/theme";
import { spaceKeyHandler } from "./space-key";

export type CheckboxFieldProps = {
  /** Visible label, also announced by the screen reader; tapping it toggles the box. */
  label: string;
  value: boolean;
  onValueChange(next: boolean): void;
  /** Shown under the box with `role="alert"` (read when it appears on the web). */
  error?: string;
  disabled?: boolean;
  testID?: string;
  /** The box itself, to be focused on the web when the error shows up. */
  ref?: Ref<PressableInstance>;
};

const BOX_SIZE = 24;

/**
 * A check box drawn with a `Pressable` (plan 0011, decision 5): a check box for VoiceOver, TalkBack
 * and the browser (`role="checkbox"` with `aria-checked`, Tab, Enter and the space bar), in the app
 * colors.
 */
export function CheckboxField({
  label,
  value,
  onValueChange,
  error,
  disabled = false,
  testID,
  ref,
}: CheckboxFieldProps) {
  const border = error === undefined ? (value ? colors.tint : colors.fieldBorder) : colors.danger;
  return (
    <View style={{ gap: spacing.xs }}>
      <Pressable
        ref={ref}
        testID={testID}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: value, disabled }}
        accessibilityLabel={label}
        disabled={disabled}
        onPress={() => onValueChange(!value)}
        onKeyDown={spaceKeyHandler(() => onValueChange(!value), disabled)}
        style={{
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.sm,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <View
          style={{
            width: BOX_SIZE,
            height: BOX_SIZE,
            borderRadius: 6,
            borderWidth: 2,
            borderColor: border,
            backgroundColor: value ? colors.tint : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {value ? (
            <Text style={{ color: colors.onTint, fontSize: 16, fontWeight: "700" }}>✓</Text>
          ) : null}
        </View>
        <Text style={[type.body, { flex: 1, color: colors.label }]}>{label}</Text>
      </Pressable>
      {error === undefined ? null : (
        <Text selectable role="alert" style={[type.footnote, { color: colors.danger }]}>
          {error}
        </Text>
      )}
    </View>
  );
}
