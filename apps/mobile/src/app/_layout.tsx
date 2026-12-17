import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { AuthProvider, SplashGate } from "@/features/auth/auth-context";

// Keep the splash until the stored session is read (SplashGate hides it).
void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <AuthProvider>
      <SplashGate>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerTitle: "Rastreio Fácil" }} />
      </SplashGate>
    </AuthProvider>
  );
}
