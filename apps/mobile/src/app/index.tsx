import { StyleSheet, Text, View } from "react-native";
import { RULES } from "@rastreio/shared";

// Placeholder home screen. Next step: login + "paste load code" flow.
export default function HomeScreen() {
  const reward = (RULES.DRIVER_REWARD_CENTS / 100).toFixed(2).replace(".", ",");

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Rastreio Fácil</Text>
      <Text>Conclua a carga e receba R$ {reward}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  title: { fontSize: 24, fontWeight: "700" },
});
