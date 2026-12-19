import type { ErrorBoundaryProps } from "expo-router";
import { Text, View } from "react-native";
import { Button } from "@/components/ui/button";
import { colors, spacing, type } from "@/theme";

export const ERROR_BOUNDARY_TEXT = "Algo deu errado. Tente de novo.";

/**
 * Last screen of the app: shown by Expo Router instead of a blank page when a render throws. Never
 * shows the error message (it may carry account data); the button retries the route.
 */
export function ErrorBoundary({ retry }: ErrorBoundaryProps) {
  return (
    <View
      style={{
        flex: 1,
        justifyContent: "center",
        gap: spacing.md,
        padding: spacing.lg,
        backgroundColor: colors.background,
      }}
    >
      <Text style={[type.body, { color: colors.label, textAlign: "center" }]}>
        {ERROR_BOUNDARY_TEXT}
      </Text>
      <Button label="Tentar de novo" onPress={() => void retry()} />
    </View>
  );
}
