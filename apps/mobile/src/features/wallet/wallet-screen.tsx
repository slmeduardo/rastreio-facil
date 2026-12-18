import { formatCents, RULES, type Wallet, type WalletEntry } from "@rastreio/shared";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as walletApi from "@/api/wallet-api";
import { ContentPage } from "@/components/content-page";
import { Loading } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { ListRow } from "@/components/ui/list-row";
import { Notice } from "@/components/ui/notice";
import { Totem } from "@/components/ui/totem";
import { useApiQuery } from "@/hooks/use-api-query";
import { colors, radius, spacing, type } from "@/theme";
import { PIX_KEY_LABEL, PixKeyForm } from "./pix-key-form";
import { WithdrawDialog } from "./withdraw-dialog";

const TITLE = "Carteira";
const note = [type.footnote, { color: colors.secondaryLabel }];
const group = {
  backgroundColor: colors.surface,
  borderWidth: 1,
  borderColor: colors.separator,
  borderRadius: radius.lg,
  overflow: "hidden",
} as const;

const pad = (value: number) => String(value).padStart(2, "0");

const shortDate = (iso: string) => {
  const date = new Date(iso);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
};

const dateTime = (iso: string) => {
  const date = new Date(iso);
  return `${shortDate(iso)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

/** The soonest future release among the reward entries (rule 4.4). */
function nextRelease(entries: WalletEntry[]): string | null {
  const now = Date.now();
  let earliest: number | null = null;
  for (const entry of entries) {
    if (entry.kind !== "reward") {
      continue;
    }
    const time = new Date(entry.availableAt).getTime();
    if (!Number.isFinite(time) || time <= now) {
      continue;
    }
    if (earliest === null || time < earliest) {
      earliest = time;
    }
  }
  return earliest === null ? null : new Date(earliest).toISOString();
}

/** The driver wallet (rules 4.4 and 4.5): balance, withdrawal, Pix key and history. */
export function WalletScreen() {
  const { data, error, reload, replace } = useApiQuery(walletApi.getWallet);
  const [editingKey, setEditingKey] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  return (
    <ContentPage title={TITLE}>
      {data === null && error === null ? <Loading /> : null}
      {error !== null ? (
        <View style={{ gap: spacing.md }}>
          <Notice message={messageForSignedInAction(error)} tone="error" />
          <Button label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
        </View>
      ) : null}
      {data === null ? null : (
        <WalletContent
          wallet={data}
          reload={reload}
          replaceWallet={replace}
          editingKey={editingKey}
          onEditKey={setEditingKey}
          withdrawOpen={withdrawOpen}
          onWithdrawOpen={setWithdrawOpen}
        />
      )}
    </ContentPage>
  );
}

function WalletContent({
  wallet,
  reload,
  replaceWallet,
  editingKey,
  onEditKey,
  withdrawOpen,
  onWithdrawOpen,
}: {
  wallet: Wallet;
  reload(): void;
  replaceWallet(wallet: Wallet): void;
  editingKey: boolean;
  onEditKey(editing: boolean): void;
  withdrawOpen: boolean;
  onWithdrawOpen(open: boolean): void;
}) {
  const payout = wallet.payout;
  const release = nextRelease(wallet.history);
  const pendingLabel =
    wallet.pendingCents > 0
      ? release === null
        ? `${formatCents(wallet.pendingCents)} em espera`
        : `${formatCents(wallet.pendingCents)} em espera · libera ${shortDate(release)}`
      : "nada em espera";

  let blocker: { message: string; account?: boolean } | null = null;
  if (!wallet.emailVerified) {
    blocker = {
      message: "Para sacar, confirme o seu e-mail em Minha conta.",
      account: true,
    };
  } else if (payout === null) {
    blocker = { message: "Para sacar, cadastre o CPF e a chave Pix." };
  } else if (wallet.blockedUntil !== null) {
    blocker = { message: `Saque liberado a partir de ${dateTime(wallet.blockedUntil)}.` };
  } else if (wallet.availableCents < RULES.MIN_WITHDRAWAL_CENTS) {
    blocker = { message: `Saque mínimo de ${formatCents(RULES.MIN_WITHDRAWAL_CENTS)}.` };
  }

  const blocked = blocker !== null;
  useEffect(() => {
    if (blocked && withdrawOpen) {
      onWithdrawOpen(false);
    }
  }, [blocked, withdrawOpen, onWithdrawOpen]);

  const lastWithdrawal = wallet.history.find(
    (entry) => entry.kind === "withdrawal" && entry.withdrawal !== null,
  );
  const hasReversal = wallet.history.some((entry) => entry.kind === "withdrawal_reversal");
  const processing =
    lastWithdrawal?.withdrawal?.status === "processing" && payout !== null ? lastWithdrawal : null;
  const failed =
    lastWithdrawal?.withdrawal?.status === "failed" && hasReversal ? lastWithdrawal : null;

  return (
    <>
      <Totem
        title="Disponível para saque"
        placement="standalone"
        large
        items={[{ value: formatCents(wallet.availableCents), label: pendingLabel }]}
        footnote={`Saque mínimo de ${formatCents(RULES.MIN_WITHDRAWAL_CENTS)}`}
      />
      {wallet.expectedCents > 0 ? (
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>
          {formatCents(wallet.expectedCents)} a receber se você concluir a carga atual
        </Text>
      ) : null}

      {blocker === null ? (
        <Button
          label={`Sacar ${formatCents(wallet.availableCents)} por Pix`}
          onPress={() => onWithdrawOpen(true)}
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          <Notice message={blocker.message} />
          {blocker.account ? (
            <Button label="Ir para Minha conta" onPress={() => router.push("/account")} />
          ) : null}
        </View>
      )}

      {processing !== null && payout !== null && processing.withdrawal !== null ? (
        <Notice
          tone="success"
          message={`Saque em processamento: ${formatCents(
            Math.abs(processing.amountCents) - processing.withdrawal.feeCents,
          )} para a chave ${PIX_KEY_LABEL[payout.pixKeyType]} ${payout.pixKey}.`}
        />
      ) : null}

      {failed !== null ? (
        <View style={{ gap: spacing.sm }}>
          <Notice
            tone="error"
            message={`Saque não concluído. O Pix falhou e ${formatCents(
              Math.abs(failed.amountCents),
            )} voltou inteiro para o seu saldo. Confira a chave Pix.`}
          />
          {!editingKey ? (
            <Button label="Trocar chave Pix" variant="secondary" onPress={() => onEditKey(true)} />
          ) : null}
        </View>
      ) : null}

      {payout === null ? (
        <PixKeyForm
          askCpf
          onSaved={() => {
            onEditKey(false);
            reload();
          }}
        />
      ) : (
        <View style={{ gap: spacing.sm }}>
          <View style={group}>
            <ListRow
              code={`CPF ${payout.cpf}`}
              title="Chave Pix"
              detail={`${PIX_KEY_LABEL[payout.pixKeyType]} · ${payout.pixKey}`}
            />
          </View>
          {!editingKey && failed === null ? (
            <Button label="Trocar chave Pix" variant="secondary" onPress={() => onEditKey(true)} />
          ) : null}
          {editingKey ? (
            <View style={{ gap: spacing.sm }}>
              <PixKeyForm
                askCpf={false}
                onSaved={() => {
                  onEditKey(false);
                  reload();
                }}
              />
              <Button label="Cancelar" variant="secondary" onPress={() => onEditKey(false)} />
            </View>
          ) : null}
        </View>
      )}

      <Movements entries={wallet.history} />

      <WithdrawDialog
        visible={withdrawOpen && blocker === null}
        wallet={wallet}
        onClose={() => onWithdrawOpen(false)}
        onDone={(next) => {
          if (next === undefined) {
            reload();
            return;
          }
          replaceWallet(next);
        }}
      />
    </>
  );
}

const WITHDRAWAL_LABEL = {
  processing: "Saque em processamento",
  paid: "Saque pago",
  failed: "Saque não concluído",
} as const;

function movement(entry: WalletEntry): { title: string; detail: string; figure: string } {
  const sign = entry.amountCents > 0 ? "+" : "−";
  const figure = `${sign} ${formatCents(Math.abs(entry.amountCents))}`;
  switch (entry.kind) {
    case "reward": {
      const pending = new Date(entry.availableAt).getTime() > Date.now();
      return {
        title: "Prêmio de carga concluída",
        detail: `${shortDate(entry.createdAt)}${pending ? ` · libera ${shortDate(entry.availableAt)}` : ""}`,
        figure,
      };
    }
    case "withdrawal":
      return {
        title: WITHDRAWAL_LABEL[entry.withdrawal?.status ?? "processing"],
        detail: `Chave Pix · ${shortDate(entry.createdAt)}`,
        figure,
      };
    case "withdrawal_reversal":
      return { title: "Valor devolvido: o Pix falhou", detail: shortDate(entry.createdAt), figure };
    case "account_deleted_forfeit":
      return { title: "Saldo encerrado", detail: shortDate(entry.createdAt), figure };
    default: {
      const _exhaustive: never = entry.kind;
      return _exhaustive;
    }
  }
}

function Movements({ entries }: { entries: WalletEntry[] }) {
  return (
    <View style={{ gap: spacing.sm }}>
      <Text style={[type.title, { color: colors.label }]} accessibilityRole="header">
        Movimentos
      </Text>
      {entries.length === 0 ? (
        <Text style={note}>Nada por aqui ainda.</Text>
      ) : (
        <View style={group}>
          {entries.map((entry, index) => {
            const row = movement(entry);
            return (
              <ListRow
                key={entry.id}
                title={row.title}
                detail={row.detail}
                figure={row.figure}
                divided={index > 0}
              />
            );
          })}
        </View>
      )}
    </View>
  );
}
