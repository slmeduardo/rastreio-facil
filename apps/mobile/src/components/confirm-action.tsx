import { useState } from "react";
import { Text } from "react-native";
import { colors, type } from "@/theme";
import { SubmitButton } from "./submit-button";

/** An action that cannot be undone: the consequences first, with a way back. */
export function ConfirmAction({
  label,
  consequences,
  confirmLabel,
  busy,
  disabled,
  onConfirm,
}: {
  label: string;
  consequences: string;
  confirmLabel: string;
  busy: boolean;
  disabled: boolean;
  onConfirm(): void;
}) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <SubmitButton
        label={label}
        busyLabel={label}
        onPress={() => setConfirming(true)}
        destructive
        variant="secondary"
      />
    );
  }
  return (
    <>
      <Text style={[type.body, { color: colors.label }]}>{consequences}</Text>
      <SubmitButton
        label={confirmLabel}
        busyLabel="Aguarde…"
        busy={busy}
        disabled={disabled}
        onPress={onConfirm}
        destructive
      />
      <SubmitButton
        label="Voltar"
        busyLabel="Voltar"
        variant="secondary"
        disabled={busy}
        onPress={() => setConfirming(false)}
      />
    </>
  );
}
