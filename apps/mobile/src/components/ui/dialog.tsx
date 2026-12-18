import { Modal, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { colors, continuousCorners, palette, radius, spacing, type } from "@/theme";
import { SubmitButton } from "../submit-button";

const WIDE_MIN_WIDTH = 640;
const DIALOG_MAX_WIDTH = 440;

export type DialogProps = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  busyLabel: string;
  busy?: boolean;
  /** The confirmation is off (a `429` wait), the way back stays on. */
  disabled?: boolean;
  destructive?: boolean;
  onConfirm(): void;
  onCancel(): void;
  cancelLabel?: string;
};

/** A confirmation with its consequences, before an action that cannot be undone. */
export function Dialog({
  visible,
  title,
  message,
  confirmLabel,
  busyLabel,
  busy = false,
  disabled = false,
  destructive = false,
  onConfirm,
  onCancel,
  cancelLabel = "Voltar",
}: DialogProps) {
  const { width } = useWindowDimensions();
  const wide = process.env.EXPO_OS === "web" && width >= WIDE_MIN_WIDTH;
  const panelAccessibility =
    process.env.EXPO_OS === "web"
      ? { role: "dialog" as const, "aria-modal": true, "aria-label": title }
      : { accessible: true, accessibilityRole: "dialog" as const };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade" // Escape and the Android back close it, but not while the action runs: its answer must be seen.
      onRequestClose={busy ? () => undefined : onCancel}
    >
      <View
        style={{
          flex: 1,
          justifyContent: wide ? "center" : "flex-end",
          alignItems: "center",
        }}
      >
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: palette.shadow, opacity: 0.45 }]}
        />
        <View
          accessibilityViewIsModal
          {...panelAccessibility}
          style={{
            ...continuousCorners,
            width: "100%",
            maxWidth: wide ? DIALOG_MAX_WIDTH : undefined,
            padding: spacing.lg,
            gap: spacing.md,
            backgroundColor: colors.surface,
            borderTopLeftRadius: wide ? radius.xl : radius.sheet,
            borderTopRightRadius: wide ? radius.xl : radius.sheet,
            borderBottomLeftRadius: wide ? radius.xl : 0,
            borderBottomRightRadius: wide ? radius.xl : 0,
          }}
        >
          <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
            {title}
          </Text>
          <Text style={[type.body, { color: colors.secondaryLabel }]}>{message}</Text>
          <SubmitButton
            label={confirmLabel}
            busyLabel={busyLabel}
            busy={busy}
            disabled={disabled}
            destructive={destructive}
            onPress={onConfirm}
          />
          <SubmitButton
            label={cancelLabel}
            busyLabel={cancelLabel}
            variant="secondary"
            disabled={busy}
            onPress={onCancel}
          />
        </View>
      </View>
    </Modal>
  );
}
