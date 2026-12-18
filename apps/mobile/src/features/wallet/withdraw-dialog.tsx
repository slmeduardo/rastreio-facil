import { formatCents, type Wallet } from "@rastreio/shared";
import { useRef } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as walletApi from "@/api/wallet-api";
import { Dialog } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/notice";
import { useAuth } from "@/features/auth/auth-context";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { PIX_KEY_LABEL } from "./pix-key-form";
import { newRequestId } from "./request-id";

const row = {
  flexDirection: "row",
  justifyContent: "space-between",
  alignItems: "baseline",
} as const;

/**
 * Confirms the Pix withdrawal (rule 4.5): the driver sees "withdrawal − fee = you receive" before
 * sending. The `requestId` is kept while the result is unknown, so a retry never pays twice.
 */
export function WithdrawDialog({
  visible,
  wallet,
  onClose,
  onDone,
}: {
  visible: boolean;
  wallet: Wallet;
  onClose(): void;
  onDone(): void;
}) {
  const { api, accountScope } = useAuth();
  const submit = useSubmit<Wallet>();
  // Kept while the result is unknown, so confirming again never pays twice.
  const requestId = useRef<string | null>(null);
  const amountCents = wallet.availableCents;
  const payout = wallet.payout;

  async function send(): Promise<void> {
    if (submit.busy || submit.coolingDown) {
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    requestId.current ??= newRequestId();
    const request = { requestId: requestId.current, amountCents, feeCents: wallet.feeCents };
    const result = await submit.submit(() => walletApi.withdraw(api, scope, request));
    if (result === null) {
      return;
    }
    if (result.ok) {
      requestId.current = null;
      onClose();
      onDone();
      return;
    }
    if (result.error.kind === "api" && result.error.status < 500) {
      requestId.current = null;
    }
  }

  const failure = submit.error === null ? null : messageForSignedInAction(submit.error);
  const message =
    payout === null
      ? ""
      : `Chave ${PIX_KEY_LABEL[payout.pixKeyType]} ${payout.pixKey} · o Pix cai em até alguns minutos.`;

  return (
    <Dialog
      visible={visible && payout !== null}
      title={`Sacar ${formatCents(amountCents)}?`}
      message={message}
      confirmLabel="Confirmar saque"
      busyLabel={submit.busy ? "Enviando…" : undefined}
      busy={submit.busy || submit.coolingDown}
      onConfirm={() => void send()}
      onCancel={onClose}
    >
      <View style={{ gap: spacing.sm }}>
        <View style={row}>
          <Text style={[type.body, { color: colors.label }]}>Saque</Text>
          <Text style={[type.body, { color: colors.label, fontVariant: ["tabular-nums"] }]}>
            {formatCents(amountCents)}
          </Text>
        </View>
        <View style={row}>
          <Text style={[type.body, { color: colors.label }]}>Taxa do Pix</Text>
          <Text style={[type.body, { color: colors.label, fontVariant: ["tabular-nums"] }]}>
            − {formatCents(wallet.feeCents)}
          </Text>
        </View>
        <View style={row}>
          <Text style={[type.body, { color: colors.label, fontWeight: "700" }]}>Você recebe</Text>
          <Text
            style={[
              type.headline,
              { color: colors.label, fontWeight: "800", fontVariant: ["tabular-nums"] },
            ]}
          >
            {formatCents(amountCents - wallet.feeCents)}
          </Text>
        </View>
        {failure === null ? null : <Notice message={failure} tone="error" />}
      </View>
    </Dialog>
  );
}
