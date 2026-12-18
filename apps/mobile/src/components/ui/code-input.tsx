import { Text, TextInput, View } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";
import { Button } from "./button";
import { codeGroups } from "./code-chips";

export type CodeInputProps = {
  /** Only letters and numbers, upper case: the field shows the groups of four. */
  value: string;
  onChangeText(text: string): void;
  onSubmit(): void;
  buttonLabel: string;
  busy?: boolean;
  disabled?: boolean;
  error?: string;
};

/** The load code over the graphite of the AppBar, with the action beside it. */
export function CodeInput({
  value,
  onChangeText,
  onSubmit,
  buttonLabel,
  busy = false,
  disabled = false,
  error,
}: CodeInputProps) {
  const off = busy || disabled;
  return (
    <View style={{ gap: spacing.xs }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <TextInput
          accessibilityLabel="Código da carga"
          accessibilityHint={error}
          value={codeGroups(value).join(" ")}
          onChangeText={(text) => onChangeText(text.replace(/[^a-zA-Z0-9]/g, "").toUpperCase())}
          onSubmitEditing={off ? undefined : onSubmit}
          editable={!off}
          autoCapitalize="characters"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          textContentType="none"
          importantForAutofill="no"
          returnKeyType="go"
          style={[
            type.route,
            continuousCorners,
            {
              flex: 1,
              minWidth: 0,
              minHeight: 48,
              paddingHorizontal: spacing.md - 4,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: error === undefined ? colors.fieldBorder : colors.signal,
              backgroundColor: colors.fieldBackground,
              color: colors.label,
              fontWeight: "700",
              letterSpacing: 1.2,
            },
          ]}
        />
        <Button
          label={buttonLabel}
          busy={busy}
          busyLabel="Abrindo…"
          disabled={disabled}
          onPress={onSubmit}
        />
      </View>
      {error === undefined ? null : (
        <Text
          selectable
          accessibilityRole="alert"
          style={[type.footnote, { color: colors.signal }]}
        >
          {error}
        </Text>
      )}
    </View>
  );
}
