import { Stack } from "expo-router";
import { useAuth } from "@/features/auth/auth-context";

/**
 * The signed-in area, mounted again whenever the account changes: a switch from account A to B
 * (a sign-in over another session) does not pass the guard, and without the key a form started
 * by A could be sent as B.
 */
export function AccountStack() {
  const { state } = useAuth();
  // Only mounted signed in (the guard); the fallback key never shows up in practice.
  const key = state.status === "signedIn" ? state.user.id : "signed-out";
  return <Stack key={key} />;
}
