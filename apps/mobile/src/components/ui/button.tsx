import { ActivityIndicator, Pressable, Text, type ViewStyle } from "react-native";
import { colors, continuousCorners, palette, radius, spacing, TOUCH_TARGET, type } from "@/theme";

/**
 * - `primary`: amber, the one main action of a screen (DESIGN.md: one amber button per screen).
 * - `secondary`: white with a border, every other action.
 * - `outline`: isolated destructive actions that still need a confirmation step ("Cancelar
 *   carga", "Encerrar carga", "Trocar de motorista").
 * - `danger`: the confirmation itself ("Excluir conta").
 */
export type ButtonVariant = "primary" | "secondary" | "outline" | "danger";

type Look = { background: string; border: string; content: string };

const LOOKS: Record<ButtonVariant, Look> = {
  primary: { background: colors.accent, border: colors.accent, content: colors.onAccent },
  secondary: { background: colors.surface, border: palette.border, content: colors.label },
  outline: { background: "transparent", border: palette.border, content: colors.label },
  danger: { background: colors.danger, border: colors.danger, content: colors.onTint },
};

export function buttonLook(variant: ButtonVariant): Look {
  return LOOKS[variant];
}

export function buttonStyle(variant: ButtonVariant, state: { pressed: boolean; off: boolean }) {
  const look = LOOKS[variant];
  return {
    ...continuousCorners,
    minHeight: variant === "outline" ? TOUCH_TARGET - 2 : TOUCH_TARGET + 4,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: look.background,
    borderWidth: 1.5,
    borderColor: look.border,
    opacity: state.off ? 0.45 : state.pressed ? 0.82 : 1,
  } satisfies ViewStyle;
}

export function buttonLabelStyle(variant: ButtonVariant) {
  return [
    type.body,
    {
      color: LOOKS[variant].content,
      fontWeight: variant === "primary" ? "800" : variant === "outline" ? "600" : "700",
    },
  ] as const;
}

export type ButtonProps = {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  busy?: boolean;
  /** Shown while busy ("Pagando…"). */
  busyLabel?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
};

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  busy = false,
  busyLabel,
  accessibilityLabel,
  accessibilityHint,
}: ButtonProps) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      aria-busy={busy}
      accessibilityHint={accessibilityHint}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => buttonStyle(variant, { pressed, off })}
    >
      {busy ? <ActivityIndicator color={LOOKS[variant].content} /> : null}
      <Text style={buttonLabelStyle(variant)}>{busy && busyLabel ? busyLabel : label}</Text>
    </Pressable>
  );
}
