import { Pressable, Text, View } from "react-native";
import { colors, palette, spacing, TOUCH_TARGET, type } from "@/theme";

export type ListRowProps = {
  /** The load code, small and tracked, on top. */
  code?: string;
  title: string;
  detail?: string;
  /** One more line under the detail, smaller ("Liberado nessa data se não houver decisão."). */
  detailNote?: string;
  /** Makes the detail text selectable (addresses the driver may copy). */
  selectable?: boolean;
  /** The main number, right aligned: "152 km", "R$ 7,00", "—". */
  figure?: string;
  /** Under the figure: "18:40", "sem sinal". */
  figureNote?: string;
  /** Calm gray figure (no signal, nothing yet). */
  quiet?: boolean;
  /** Amber edge on the open item. */
  selected?: boolean;
  /** A text action on the right instead of a figure ("Editar"). */
  action?: string;
  onPress?: () => void;
  /** Draws the divider above (every row but the first of a card). */
  divided?: boolean;
};

/** A row inside a `Card padded={false}`: loads, suggestions, wallet entries. */
export function ListRow({
  code,
  title,
  detail,
  detailNote,
  selectable = false,
  figure,
  figureNote,
  quiet = false,
  selected = false,
  action,
  onPress,
  divided = false,
}: ListRowProps) {
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityState={selected ? { selected } : undefined}
      aria-current={selected ? "true" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: TOUCH_TARGET + 8,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md - 4,
        paddingVertical: spacing.md - 4,
        paddingHorizontal: spacing.md - 2,
        borderTopWidth: divided ? 1 : 0,
        borderTopColor: colors.separator,
        borderLeftWidth: selected ? 4 : 0,
        borderLeftColor: colors.accent,
        // The amber stripe alone is under 3:1 on white (WCAG 1.4.11): the selected row is also tinted.
        backgroundColor: pressed || selected ? colors.background : colors.surface,
      })}
    >
      <View style={{ flex: 1, gap: 1 }}>
        {code ? <Text style={[type.code, { color: colors.secondaryLabel }]}>{code}</Text> : null}
        <Text style={[type.callout, { color: colors.label, fontWeight: "700" }]}>{title}</Text>
        {detail ? (
          <Text selectable={selectable} style={[type.footnote, { color: colors.secondaryLabel }]}>
            {detail}
          </Text>
        ) : null}
        {detailNote ? (
          <Text style={[type.footnote, { color: colors.secondaryLabel }]}>{detailNote}</Text>
        ) : null}
      </View>
      {figure ? (
        <View style={{ alignItems: "flex-end" }}>
          <Text
            style={[
              type.listNumber,
              { color: quiet ? palette.muted : colors.label, fontVariant: ["tabular-nums"] },
            ]}
          >
            {figure}
          </Text>
          {figureNote ? (
            <Text style={[type.caption, { color: colors.secondaryLabel }]}>{figureNote}</Text>
          ) : null}
        </View>
      ) : null}
      {action ? (
        <Text
          style={[
            type.callout,
            { color: colors.tint, fontWeight: "700", textDecorationLine: "underline" },
          ]}
        >
          {action}
        </Text>
      ) : null}
    </Pressable>
  );
}
