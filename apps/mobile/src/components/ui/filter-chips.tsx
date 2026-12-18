import { Pressable, Text, View } from "react-native";
import { spaceKeyHandler } from "@/components/space-key";
import { colors, continuousCorners, radius, spacing, TOUCH_TARGET, type } from "@/theme";

export type FilterChipsProps = {
  /** Names the group for screen readers ("Filtrar cargas"). */
  label: string;
  options: readonly { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
};

/** A wrapping row of single-choice chips, laid out in the "Luz de Posto" tokens. */
export function FilterChips({ label, options, value, onChange }: FilterChipsProps) {
  return (
    <View
      accessible
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}
    >
      {options.map((option) => {
        const checked = option.id === value;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked }}
            aria-checked={checked}
            onPress={() => onChange(option.id)}
            onKeyDown={spaceKeyHandler(() => onChange(option.id), false)}
            style={{
              ...continuousCorners,
              minHeight: TOUCH_TARGET,
              justifyContent: "center",
              paddingHorizontal: spacing.md,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: checked ? colors.chrome : colors.separator,
              backgroundColor: checked ? colors.chrome : colors.surface,
            }}
          >
            <Text
              style={[
                type.callout,
                {
                  color: checked ? colors.onChrome : colors.secondaryLabel,
                  fontWeight: checked ? "700" : "600",
                },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
