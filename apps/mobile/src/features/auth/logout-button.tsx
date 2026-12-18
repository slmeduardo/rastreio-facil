import { useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "./auth-context";

/**
 * "Sair da conta": the device is cleared at once and the guard goes back to the login, which shows
 * the notice if the device session could not be deleted. No confirmation until plan 0026.
 */
export function LogoutButton() {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  return (
    <SubmitButton
      label="Sair da conta"
      busyLabel="Saindo…"
      variant="secondary"
      busy={busy}
      onPress={() => {
        setBusy(true);
        // The home unmounts when the state turns signedOut; nothing to update here afterwards.
        void logout();
      }}
    />
  );
}
