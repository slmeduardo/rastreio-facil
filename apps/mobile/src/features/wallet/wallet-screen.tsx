import { formatCents, RULES, type Wallet, type WalletEntry } from "@rastreio/shared";
import { Link } from "expo-router";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as walletApi from "@/api/wallet-api";
import { Card } from "@/components/card";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";
import { PIX_KEY_LABEL, PixKeyForm } from "./pix-key-form";
import { newRequestId } from "./request-id";

const TITLE = "Carteira";
const body = [type.body, { color: colors.label }];
const note = [type.footnote, { color: colors.secondaryLabel }];

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The driver wallet (rules 4.4 and 4.5): balance, withdrawal, Pix key and history. */
export function WalletScreen() {
  const { data, error, reload } = useApiQuery(walletApi.getWallet);
  const [editingKey, setEditingKey] = useState(false);

  return (
    <ContentPage title={TITLE}>
      <FormAlert message={error === null ? null : messageForSignedInAction(error)} />
      {data === null && error === null ? <Loading /> : null}
      {data === null ? (
        error === null ? null : (
          <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
        )
      ) : (
        <>
          <Card>
            <Text style={[type.title, { color: colors.label }]}>
              Disponível: {formatCents(data.availableCents)}
            </Text>
            {data.pendingCents > 0 ? (
              <Text style={body}>
                Liberando ({RULES.REWARD_HOLD_HOURS / 24} dias após a conclusão):{" "}
                {formatCents(data.pendingCents)}
              </Text>
            ) : null}
            <Text style={body}>A receber se concluir: {formatCents(data.expectedCents)}</Text>
          </Card>
          <Withdraw wallet={data} onDone={reload} />
          {data.payout ? (
            <Text style={body}>
              CPF {data.payout.cpf} · chave ({PIX_KEY_LABEL[data.payout.pixKeyType]}){" "}
              {data.payout.pixKey}
            </Text>
          ) : null}
          {data.payout === null || editingKey ? (
            <PixKeyForm
              askCpf={data.payout === null}
              onSaved={() => {
                setEditingKey(false);
                reload();
              }}
            />
          ) : (
            <SubmitButton
              label="Trocar chave Pix"
              busyLabel="Trocar chave Pix"
              onPress={() => setEditingKey(true)}
            />
          )}
          <History entries={data.history} />
        </>
      )}
    </ContentPage>
  );
}

/** Shows "withdrawal − fee = you receive" before the confirmation (rule 4.5). */
function Withdraw({ wallet, onDone }: { wallet: Wallet; onDone(): void }) {
  const { api, accountScope } = useAuth();
  const submit = useSubmit<Wallet>();
  // Kept while the result is unknown, so confirming again never pays twice.
  const requestId = useRef<string | null>(null);
  const amountCents = wallet.availableCents;

  async function send(): Promise<void> {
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
    if (result.ok || (result.error.kind === "api" && result.error.status < 500)) {
      requestId.current = null;
      onDone();
    }
  }

  const failure = submit.error === null ? null : messageForSignedInAction(submit.error);
  let blocker: string | null = null;
  if (!wallet.emailVerified) {
    blocker = "Para sacar, confirme o seu e-mail em Minha conta.";
  } else if (wallet.payout === null) {
    blocker = "Para sacar, cadastre o CPF e a chave Pix.";
  } else if (wallet.blockedUntil !== null) {
    blocker = `Saque liberado a partir de ${dateTime(wallet.blockedUntil)}.`;
  } else if (amountCents < RULES.MIN_WITHDRAWAL_CENTS) {
    blocker = `Saque mínimo: ${formatCents(RULES.MIN_WITHDRAWAL_CENTS)}.`;
  }

  return (
    <View style={{ gap: spacing.sm }}>
      {blocker === null ? (
        <>
          <Text style={body}>
            Saque {formatCents(amountCents)} − taxa do Pix {formatCents(wallet.feeCents)} = você
            recebe {formatCents(amountCents - wallet.feeCents)}
          </Text>
          <SubmitButton
            label="Confirmar saque"
            busyLabel="Enviando…"
            busy={submit.busy}
            disabled={submit.coolingDown}
            onPress={() => void send()}
          />
        </>
      ) : (
        <Text style={note}>{blocker}</Text>
      )}
      {!wallet.emailVerified ? (
        <Link href="/account" style={[type.body, { color: colors.tint }]}>
          <Text>Minha conta</Text>
        </Link>
      ) : null}
      <FormAlert message={failure} />
    </View>
  );
}

const WITHDRAWAL_LABEL = {
  processing: "Saque em processamento",
  paid: "Saque pago",
  failed: "Saque não concluído",
} as const;

function entryLabel(entry: WalletEntry): string {
  switch (entry.kind) {
    case "reward":
      return "Prêmio de carga concluída";
    case "withdrawal":
      return `${WITHDRAWAL_LABEL[entry.withdrawal?.status ?? "processing"]} (taxa ${formatCents(entry.withdrawal?.feeCents ?? 0)})`;
    case "withdrawal_reversal":
      return "Valor devolvido: o Pix falhou";
    case "account_deleted_forfeit":
      return "Saldo encerrado";
  }
}

function History({ entries }: { entries: WalletEntry[] }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[type.title, { color: colors.label }]}>Histórico</Text>
      {entries.length === 0 ? <Text style={note}>Nada por aqui ainda.</Text> : null}
      {entries.map((entry) => (
        <View key={entry.id}>
          <Text style={body}>
            {entryLabel(entry)}: {formatCents(entry.amountCents)}
          </Text>
          <Text style={note}>{dateTime(entry.createdAt)}</Text>
        </View>
      ))}
    </View>
  );
}
