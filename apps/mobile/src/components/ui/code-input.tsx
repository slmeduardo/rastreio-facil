import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";
import { Button } from "./button";
import { codeGroups } from "./code-chips";

const CODE_NOTE = "Maiúsculas ou minúsculas, tanto faz. Uma carga ativa por vez.";

type Selection = { start: number; end: number };

function formatCode(value: string): string {
  return codeGroups(value).join(" ");
}

/** Cursor offset in the formatted groups after `count` clean characters. */
function positionAfter(count: number): number {
  return count <= 0 ? 0 : count + Math.floor((count - 1) / 4);
}

/** Clean cursor offset after one edit between two code values. */
function editedCursor(before: string, after: string): number {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  return prefix + (after.length - prefix - suffix);
}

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
  const [selection, setSelection] = useState<Selection | undefined>(undefined);
  const shown = formatCode(value);

  function handleChangeText(text: string): void {
    const cleaned = text.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    if (cleaned === value) {
      if (text.length < shown.length) {
        // Deleting a separator recreates it: drop the code character before the cursor instead.
        let cursor = 0;
        while (cursor < text.length && text[cursor] === shown[cursor]) {
          cursor += 1;
        }
        const before = text.slice(0, cursor).replace(/[^a-zA-Z0-9]/g, "").length;
        const index = before - 1;
        if (index >= 0) {
          const next = value.slice(0, index) + value.slice(index + 1);
          const at = positionAfter(index);
          onChangeText(next);
          setSelection({ start: at, end: at });
          return;
        }
        setSelection({ start: cursor, end: cursor });
      }
      return;
    }
    const at = positionAfter(editedCursor(value, cleaned));
    onChangeText(cleaned);
    setSelection({ start: at, end: at });
  }

  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[type.footnote, { color: colors.onChrome, fontWeight: "600" }]}>
        Código da carga
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <TextInput
          accessibilityLabel="Código da carga"
          accessibilityHint={error}
          value={shown}
          selection={selection}
          onSelectionChange={(event) => setSelection(event.nativeEvent.selection)}
          onChangeText={handleChangeText}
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
      <Text style={[type.footnote, { color: colors.onChromeMuted }]}>{CODE_NOTE}</Text>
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
