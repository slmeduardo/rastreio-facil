import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { colors, elevation, radius, spacing, type } from "@/theme";
import { Button } from "./button";

export type DialogProps = {
  visible: boolean;
  title: string;
  message: string;
  /** Extra content between the message and the buttons (e.g. the withdrawal breakdown). */
  children?: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  /** Defaults to "Voltar". */
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  /** Disables only the confirm button, keeping "Voltar" available (e.g. a Retry-After wait). */
  confirmDisabled?: boolean;
  onConfirm(): void;
  onCancel(): void;
};

/** A confirmation sheet over a dimmed screen (withdraw, give up a load, interrupt a trip). */
export function Dialog({
  visible,
  title,
  message,
  children,
  confirmLabel,
  busyLabel,
  cancelLabel = "Voltar",
  destructive = false,
  busy = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: DialogProps) {
  const cancel = busy ? undefined : onCancel;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={cancel}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable
          accessible={false}
          onPress={cancel}
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.chrome, opacity: 0.55 }]}
        />
        <View
          accessibilityViewIsModal
          style={{
            backgroundColor: colors.background,
            borderTopLeftRadius: radius.sheet,
            borderTopRightRadius: radius.sheet,
            paddingHorizontal: spacing.md,
            paddingTop: spacing.lg,
            paddingBottom: spacing.xl,
            gap: spacing.md,
            ...elevation.panel,
          }}
        >
          <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
            {title}
          </Text>
          <Text style={[type.body, { color: colors.label }]}>{message}</Text>
          {children}
          <View style={{ gap: spacing.sm }}>
            <Button
              label={confirmLabel}
              variant={destructive ? "danger" : "primary"}
              busy={busy}
              busyLabel={busyLabel}
              disabled={confirmDisabled}
              onPress={onConfirm}
            />
            <Button label={cancelLabel} variant="secondary" disabled={busy} onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
