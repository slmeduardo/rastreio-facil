import { formatCents, RULES } from "@rastreio/shared";
import { StyleSheet, Text, View } from "react-native";

// Placeholder home screen. Next step: login + "paste load code" flow.
export function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Rastreio Fácil</Text>
      <Text>Conclua a carga e receba {formatCents(RULES.DRIVER_REWARD_CENTS)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  title: { fontSize: 24, fontWeight: "700" },
});
