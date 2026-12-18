import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { AuthProvider, SplashGate } from "@/features/auth/auth-context";
import type { SessionStore } from "@/features/auth/session-store";
import { useAppFonts } from "@/theme";
import { RootNavigator } from "./root-navigator";

// Keep the splash until the stored session is read (SplashGate hides it).
void SplashScreen.preventAutoHideAsync();

/**
 * The whole root of the app: the root layout renders it with the default store, and the screen
 * tests with an in-memory one, so both mount the same tree.
 */
export function AppRoot({ store }: { store?: SessionStore }) {
  // The splash stays up until the number font is ready (or failed: then the system font shows).
  const fontsReady = useAppFonts();
  if (!fontsReady) return null;
  return (
    <AuthProvider store={store}>
      <SplashGate>
        <StatusBar style="light" />
        <RootNavigator />
      </SplashGate>
    </AuthProvider>
  );
}
