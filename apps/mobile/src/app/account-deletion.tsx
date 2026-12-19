import { useAuth } from "@/features/auth/auth-context";
import { AccountDeletionScreen } from "@/features/legal/account-deletion-screen";

// Outside both groups: the public account deletion page opens signed in or out (part 19).
// The route reads the session so the screen itself stays free of features/auth.
export default function AccountDeletionRoute() {
  const { state } = useAuth();
  return <AccountDeletionScreen signedIn={state.status === "signedIn"} />;
}
