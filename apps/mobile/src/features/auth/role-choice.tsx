import type { UserRole } from "@rastreio/shared";
import type { Ref } from "react";
import { Pressable, type PressableInstance, Text, View } from "react-native";
import { spaceKeyHandler } from "@/components/space-key";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";

/** Fixed order on every platform (Em aberto 4 of plan 0011). */
const ROLES: readonly UserRole[] = ["shipper", "driver"];

function roleTexts(role: UserRole): { title: string; description: string } {
  switch (role) {
    case "shipper":
      return { title: "Sou embarcador", description: "Mando cargas e acompanho pelo site" };
    case "driver":
      return { title: "Sou motorista", description: "Transporto e uso o app no celular" };
    default: {
      const _exhaustive: never = role;
      return _exhaustive;
    }
  }
}

export type RoleChoiceProps = {
  /** `null` until the person picks one: no role is chosen for them (plan 0010, decision 12). */
  value: UserRole | null;
  onChange(role: UserRole): void;
  error?: string;
  disabled?: boolean;
  /** The first card, to be focused on the web when the error shows up. */
  ref?: Ref<PressableInstance>;
};

/** The account type, picked once (rules 1 and 3): two radio cards, none chosen at first. */
export function RoleChoice({ value, onChange, error, disabled = false, ref }: RoleChoiceProps) {
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={[type.footnote, { color: colors.secondaryLabel, fontWeight: "600" }]}>
        Tipo de conta
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Tipo de conta"
        style={{ gap: spacing.sm }}
      >
        {ROLES.map((role, index) => {
          const { title, description } = roleTexts(role);
          const checked = value === role;
          return (
            <Pressable
              key={role}
              ref={index === 0 ? ref : undefined}
              accessibilityRole="radio"
              accessibilityState={{ checked, disabled }}
              accessibilityLabel={`${title}. ${description}`}
              disabled={disabled}
              // A radio: tapping the chosen card keeps it chosen.
              onPress={() => onChange(role)}
              onKeyDown={spaceKeyHandler(() => onChange(role), disabled)}
              style={[
                continuousCorners,
                {
                  minHeight: 64,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing.md,
                  padding: spacing.md,
                  borderRadius: radius.md,
                  borderWidth: checked ? 2 : 1,
                  borderColor: checked
                    ? colors.tint
                    : error === undefined
                      ? colors.separator
                      : colors.danger,
                  backgroundColor: colors.fieldBackground,
                  opacity: disabled ? 0.5 : 1,
                },
              ]}
            >
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  borderWidth: 2,
                  borderColor: checked ? colors.tint : colors.separator,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {checked ? (
                  <View
                    style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: colors.tint }}
                  />
                ) : null}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.body, { color: colors.label, fontWeight: "600" }]}>{title}</Text>
                <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{description}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      {error === undefined ? (
        <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
          O tipo de conta não muda depois. Quem for embarcador e motorista usa dois e-mails.
        </Text>
      ) : (
        <Text selectable role="alert" style={[type.footnote, { color: colors.danger }]}>
          {error}
        </Text>
      )}
    </View>
  );
}
