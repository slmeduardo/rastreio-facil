import { useRef, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Dialog } from "@/components/ui/dialog";
import { trackingStore } from "@/features/tracking/tracking-store";
import { useAuth } from "./auth-context";

export const LOGOUT_LOSS_MESSAGE =
  "Você tem um canhoto ou pontos de rastreio que ainda não foram enviados. Se sair agora, eles se perdem e a entrega pode ficar sem comprovação.";

/**
 * "Sair da conta": with an active tracking, queued points or a receipt on the device, asks before
 * discarding them; otherwise clears the device at once. The guard goes back to the login, which
 * shows the notice if the device session could not be deleted.
 */
export function LogoutButton() {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const running = useRef(false);

  function leave(): void {
    setConfirming(false);
    setBusy(true);
    // The home unmounts when the state turns signedOut; nothing to update here afterwards.
    void logout();
  }

  async function checkAndLeave(): Promise<void> {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    let pending = false;
    try {
      const [active, points, receipt] = await Promise.all([
        trackingStore.getActive(),
        trackingStore.count(),
        trackingStore.getReceipt(),
      ]);
      pending = active !== null || points > 0 || receipt !== null;
    } catch {
      // Without reading the queue, sign out as before; the account cleanup still clears it.
    }
    running.current = false;
    if (pending) {
      setBusy(false);
      setConfirming(true);
      return;
    }
    leave();
  }

  return (
    <>
      <SubmitButton
        label="Sair da conta"
        busyLabel="Saindo…"
        variant="secondary"
        busy={busy}
        onPress={() => void checkAndLeave()}
      />
      <Dialog
        visible={confirming}
        title="Sair da conta?"
        message={LOGOUT_LOSS_MESSAGE}
        confirmLabel="Sair mesmo assim"
        cancelLabel="Voltar"
        destructive
        onConfirm={leave}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
