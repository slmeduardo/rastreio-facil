import type { ReactNode } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, elevation, radius, spacing, type } from "@/theme";
import { Button } from "./button";

// Window width from which the shipper's website uses its wide layout (navigation/sections.ts).
const WIDE_MIN_WIDTH = 640;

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
  /** Dev gallery frames only: draws inside the parent instead of the platform modal. */
  embedded?: boolean;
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
  embedded = false,
}: DialogProps) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === "web";
  const centered = isWeb && width >= WIDE_MIN_WIDTH;
  const cancel = busy ? undefined : onCancel;
  const sheet = (
    <View
      style={{
        flex: 1,
        justifyContent: centered ? "center" : "flex-end",
        ...(centered && { alignItems: "center", padding: spacing.md }),
      }}
    >
      <Pressable
        accessible={false}
        onPress={cancel}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.chrome, opacity: 0.55 }]}
      />
      <View
        testID="dialog-panel"
        {...(isWeb
          ? { role: "dialog" as const, "aria-modal": true, "aria-label": title }
          : { accessibilityViewIsModal: true })}
        style={[
          {
            maxHeight: "92%",
            backgroundColor: colors.background,
            ...elevation.panel,
          },
          centered
            ? { width: "100%", maxWidth: 440, borderRadius: radius.xl }
            : {
                borderTopLeftRadius: radius.sheet,
                borderTopRightRadius: radius.sheet,
              },
        ]}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: spacing.md,
            paddingTop: spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
            gap: spacing.md,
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
        </ScrollView>
      </View>
    </View>
  );
  if (embedded) {
    return visible ? (
      <View style={[StyleSheet.absoluteFill, { zIndex: 20 }]} pointerEvents="box-none">
        {sheet}
      </View>
    ) : null;
  }
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={cancel}>
      {sheet}
    </Modal>
  );
}
