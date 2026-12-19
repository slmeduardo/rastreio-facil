import { Stack } from "expo-router";
import { useAuth } from "@/features/auth/auth-context";
import {
  ACCOUNT_DELETION_ROUTE,
  APP_GROUP,
  RESET_PASSWORD_ROUTE,
  VERIFY_EMAIL_ROUTE,
} from "./route-names";
import { stackHeader } from "./stack-header";

/**
 * The guard decides which group is shown; on an account switch, `AccountStack` resets the
 * navigation state of the signed-in area. Signing in or out changes the session store, and the
 * guard navigates (no `router.replace` in the screens). SplashGate never lets this see "loading".
 * Outside both groups, open signed in or out: /terms (rule 13), the public account deletion page
 * (part 19, /account-deletion) and the email links of plans 0015 and 0017 (/reset-password,
 * /verify-email).
 *
 * `redirectTo` is explicit: by default a guard sends to the first allowed child of the navigator,
 * the "(auth)" group itself, which has no route of its own (no index) and ends in "not found".
 */
export function RootNavigator() {
  const { state } = useAuth();
  const signedIn = state.status === "signedIn";
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={signedIn} redirectTo="/login">
        <Stack.Screen name={APP_GROUP} />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn} redirectTo="/">
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
      <Stack.Screen name="terms" options={{ headerShown: true, header: stackHeader }} />
      <Stack.Screen
        name={ACCOUNT_DELETION_ROUTE}
        options={{ headerShown: true, header: stackHeader }}
      />
      <Stack.Screen
        name={RESET_PASSWORD_ROUTE}
        options={{ headerShown: true, header: stackHeader }}
      />
      <Stack.Screen
        name={VERIFY_EMAIL_ROUTE}
        options={{ headerShown: true, header: stackHeader }}
      />
      {/* The support panel has its own layout, session and guards (part 12). */}
      <Stack.Screen name="admin" options={{ headerShown: false }} />
    </Stack>
  );
}
