import { Link } from "expo-router";
import { Text, View } from "react-native";
import { Notice } from "@/components/ui/notice";
import { colors, spacing, TOUCH_TARGET, type } from "@/theme";

/** Body-sized link with a 48 px tall target (same as the app's text links). */
const linkStyle = [
  type.body,
  {
    color: colors.tint,
    textDecorationLine: "underline" as const,
    minHeight: TOUCH_TARGET,
    lineHeight: TOUCH_TARGET,
  },
];

/** Shown after a money action becomes a request: it awaits approval and is listed in the panel. */
export function MoneyRequestConfirmation() {
  return (
    <View style={{ gap: spacing.xs }}>
      <Notice tone="success" title="Pedido enviado" message="O pedido aguarda aprovação." />
      <Link href="/admin/money-requests" style={linkStyle}>
        <Text>Pedidos de dinheiro</Text>
      </Link>
    </View>
  );
}
