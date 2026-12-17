import { Text, View } from "react-native";
import { colors, palette, spacing, type } from "@/theme";

export const LOAD_STEPS = ["Paga", "Vinculada", "Em rastreio", "Entregue"] as const;

export type StepBarProps = {
  /** How many steps are done (0 to 4). */
  done: number;
  /** The next step is under way (waiting for the Pix, the driver, the pickup). */
  running?: boolean;
};

/** The load's four steps. Done steps stay marked; they never disappear. */
export function StepBar({ done, running = false }: StepBarProps) {
  const clamped = Math.max(0, Math.min(done, LOAD_STEPS.length));
  const current =
    clamped === LOAD_STEPS.length ? "concluída" : `etapa atual: ${LOAD_STEPS[clamped]}`;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Andamento da carga, ${current}`}
      accessibilityValue={{ min: 0, max: LOAD_STEPS.length, now: clamped }}
      style={{ gap: spacing.xs }}
    >
      <View style={{ flexDirection: "row", gap: spacing.xs }}>
        {LOAD_STEPS.map((step, index) => (
          <View
            key={step}
            style={{
              flex: 1,
              height: 6,
              borderTopLeftRadius: index === 0 ? 3 : 0,
              borderBottomLeftRadius: index === 0 ? 3 : 0,
              borderTopRightRadius: index === LOAD_STEPS.length - 1 ? 3 : 0,
              borderBottomRightRadius: index === LOAD_STEPS.length - 1 ? 3 : 0,
              backgroundColor:
                index < clamped
                  ? colors.chrome
                  : index === clamped && running
                    ? palette.amber
                    : palette.track,
            }}
          />
        ))}
      </View>
      <View style={{ flexDirection: "row" }}>
        {LOAD_STEPS.map((step, index) => (
          <Text
            key={step}
            style={[
              type.caption,
              {
                flex: 1,
                color: colors.secondaryLabel,
                textAlign:
                  index === 0 ? "left" : index === LOAD_STEPS.length - 1 ? "right" : "center",
              },
            ]}
          >
            {step}
          </Text>
        ))}
      </View>
    </View>
  );
}
