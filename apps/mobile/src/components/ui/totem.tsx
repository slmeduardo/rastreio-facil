import { Text, useWindowDimensions, View } from "react-native";
import { colors, continuousCorners, radius, spacing, type } from "@/theme";
import { CodeChips, codeGroups } from "./code-chips";

export type TotemItem = {
  /** Already formatted: "152 km", "18:40", "94%", "R$ 7,00". */
  value: string;
  /** What the number is: "faltam", "previsão", "cobertura". */
  label: string;
  /** No value yet or a calm state ("—" while there is no signal): gray, never alarm colors. */
  quiet?: boolean;
};

export type TotemProps = {
  title: string;
  /** Right of the title: the freshness of the numbers ("posição de 17:02") or the load code. */
  aside?: string;
  /** One line under the title, e.g. "Motorista: Ana" (part 24, ADR 0029). */
  driver?: string;
  items: readonly TotemItem[];
  /** One line under the numbers: where, or what happens next. */
  footnote?: string;
  /**
   * `attached` tops a bottom panel (rounded only on top, with a grab handle); `standalone` sits
   * among cards (wallet balance, a summary).
   */
  placement?: "attached" | "standalone";
  /** One big number instead of a row (the wallet balance). */
  large?: boolean;
  /** A load code, in chips under the title, before the numbers (spec 04, "Paga, com código"). */
  code?: string;
};

/**
 * The signature of "Luz de Posto": a load's live numbers, amber on graphite, readable at a glance
 * like a fuel price totem. Every live number carries its time in `aside` or `footnote`.
 */
export function Totem({
  title,
  aside,
  driver,
  items,
  footnote,
  placement = "attached",
  large = false,
  code,
}: TotemProps) {
  const attached = placement === "attached";
  // On the web `adjustsFontSizeToFit` does nothing: below 400 px, two numbers side by side would be
  // cut ("R$ 15,…"), so they get the list number size.
  const { width } = useWindowDimensions();
  const narrowWeb = process.env.EXPO_OS === "web" && width < 400 && items.length > 1;
  const summary = [
    ...(code === undefined ? [] : [`código: ${codeGroups(code).join(" ")}`]),
    ...items.map((item) => `${item.label}: ${item.value}`),
  ].join(", ");
  return (
    <View
      accessible
      accessibilityLabel={[title, aside, driver, summary, footnote].filter(Boolean).join(". ")}
      style={{
        ...continuousCorners,
        backgroundColor: colors.chrome,
        paddingHorizontal: spacing.md + 2,
        paddingTop: attached ? spacing.sm : spacing.md - 2,
        paddingBottom: spacing.md - 2,
        borderTopLeftRadius: attached ? radius.sheet : radius.xl,
        borderTopRightRadius: attached ? radius.sheet : radius.xl,
        borderBottomLeftRadius: attached ? 0 : radius.xl,
        borderBottomRightRadius: attached ? 0 : radius.xl,
      }}
    >
      {attached ? (
        <View
          style={{
            alignSelf: "center",
            width: 36,
            height: 5,
            borderRadius: 3,
            backgroundColor: colors.chromeDivider,
            marginBottom: spacing.sm,
          }}
        />
      ) : null}
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: spacing.sm }}>
        <Text style={[type.callout, { flex: 1, color: colors.onChrome, fontWeight: "700" }]}>
          {title}
        </Text>
        {aside ? (
          <Text style={[type.footnote, { color: colors.onChromeMuted }]}>{aside}</Text>
        ) : null}
      </View>
      {driver ? (
        <Text style={[type.footnote, { color: colors.onChromeMuted, marginTop: spacing.xxs }]}>
          {driver}
        </Text>
      ) : null}
      {code === undefined ? null : (
        <View style={{ marginTop: spacing.sm }}>
          <CodeChips code={code} tone="chrome" />
        </View>
      )}
      <View style={{ flexDirection: "row", marginTop: spacing.xs + 2 }}>
        {items.map((item, index) => (
          <View
            key={item.label}
            style={{
              flex: 1,
              paddingLeft: index === 0 ? 0 : spacing.md - 4,
              borderLeftWidth: index === 0 ? 0 : 1,
              borderLeftColor: colors.chromeDivider,
            }}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                type.totem,
                large ? { fontSize: 52, lineHeight: 56 } : null,
                narrowWeb ? { fontSize: 26, lineHeight: 30 } : null,
                {
                  color: item.quiet ? colors.onChromeMuted : colors.signal,
                  fontVariant: ["tabular-nums"],
                },
              ]}
            >
              {item.value}
            </Text>
            <Text style={[type.caption, { color: colors.onChromeMuted }]}>{item.label}</Text>
          </View>
        ))}
      </View>
      {footnote ? (
        <Text
          style={[
            type.caption,
            {
              color: colors.onChromeMuted,
              marginTop: spacing.sm,
              paddingTop: spacing.sm,
              borderTopWidth: 1,
              borderTopColor: colors.chromeDivider,
            },
          ]}
        >
          {footnote}
        </Text>
      ) : null}
    </View>
  );
}
