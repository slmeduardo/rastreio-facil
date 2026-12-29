import {
  type AdminRevealField,
  type AdminUserDetailResponse,
  type AdminUserDevice,
  type AdminWallet,
  formatCents,
  RULES,
  type ShipperCredits,
} from "@rastreio/shared";
import { useCanGoBack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import * as adminApi from "@/api/admin-api";
import type { ApiClient } from "@/api/client";
import { messageForError } from "@/api/error-messages";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ListRow } from "@/components/ui/list-row";
import { Notice } from "@/components/ui/notice";
import { colors, spacing, type } from "@/theme";
import {
  adminLoadStatusLabel,
  adminLoadTitle,
  CREDIT_ENTRY_LABEL,
  devicePlatformLabel,
  formatDateTime,
  USER_ROLE_LABEL,
  WALLET_ENTRY_LABEL,
  WITHDRAWAL_STATUS_LABEL,
} from "./admin-format";
import { useAdmin } from "./admin-session";
import { AdminSectionHeading, AdminShell } from "./admin-shell";
import { FraudFlagsList } from "./fraud-flags-list";
import { MoneyRequestConfirmation } from "./money-request-confirmation";
import { ReasonDialog } from "./reason-dialog";
import { useAdminQuery } from "./use-admin-query";

const REVEAL_FIELD_LABEL: Record<AdminRevealField, string> = {
  email: "e-mail",
  cpf: "CPF",
  pixKey: "chave Pix",
};

const BAN_MESSAGE = "A pessoa sai na hora e não entra mais. Não dá para desfazer pelo painel.";
const RELEASE_CPF_MESSAGE =
  "Apaga o CPF e a chave Pix desta conta para outra pessoa poder cadastrar o CPF. Não funciona se a conta já teve saque pago ou em andamento.";
const RESERVE_PAYOUT_MESSAGE =
  "O valor sai do fundo de reserva e entra na conta depois da aprovação de outro superadmin.";

/** Reads an amount in reais ("30,00" or "30.00") as integer cents; null when it is not valid. */
function parseReaisToCents(text: string): number | null {
  const normalized = text.trim().replace(",", ".");
  if (!/^\d+([.]\d{1,2})?$/.test(normalized)) {
    return null;
  }
  const [whole = "0", fraction = ""] = normalized.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** `/admin/users/[id]`: masked account, loads, money, fraud flags and the panel actions. */
export function AdminUserScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AdminUserDetail id={id} />;
}

function AdminUserDetail({ id }: { id: string }) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const request = useCallback(
    (api: ApiClient, token: string) => adminApi.getUser(api, token, id),
    [id],
  );
  const { data, error, reload, replace } = useAdminQuery(request);
  const back = canGoBack ? () => router.back() : () => router.replace("/admin");
  return (
    <AdminShell heading="Conta" onBack={back}>
      {data === null && error === null ? <Loading /> : null}
      {error === null ? null : (
        <View style={{ gap: spacing.sm }}>
          <FormAlert message={messageForError(error)} />
          <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
        </View>
      )}
      {data === null ? null : <LoadedUser id={id} data={data} replace={replace} />}
    </AdminShell>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: spacing.xxs }}>
      <Text style={[type.footnote, { color: colors.secondaryLabel, fontWeight: "600" }]}>
        {label}
      </Text>
      <Text selectable style={[type.body, { color: colors.label }]}>
        {value}
      </Text>
    </View>
  );
}

function MaskedRow({
  label,
  masked,
  revealed,
  onReveal,
}: {
  label: string;
  masked: string;
  revealed: string | undefined;
  onReveal(): void;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: spacing.sm,
      }}
    >
      <View style={{ flex: 1 }}>
        <InfoRow label={label} value={revealed ?? masked} />
      </View>
      {revealed === undefined ? (
        <Button label="Revelar" variant="secondary" onPress={onReveal} />
      ) : null}
    </View>
  );
}

function LoadedUser({
  id,
  data,
  replace,
}: {
  id: string;
  data: AdminUserDetailResponse;
  replace(next: AdminUserDetailResponse): void;
}) {
  const { api, session } = useAdmin();
  const router = useRouter();
  const [revealed, setRevealed] = useState<Partial<Record<AdminRevealField, string>>>({});
  const [revealTarget, setRevealTarget] = useState<AdminRevealField | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [banOpen, setBanOpen] = useState(false);
  const [releaseCpfOpen, setReleaseCpfOpen] = useState(false);
  const [unbanTarget, setUnbanTarget] = useState<AdminUserDevice | null>(null);
  const [feedback, setFeedback] = useState<{ title: string; message: string } | null>(null);
  const [reserveOpen, setReserveOpen] = useState(false);
  const [amountReais, setAmountReais] = useState("");
  const [amountError, setAmountError] = useState<string | undefined>(undefined);
  const [moneyRequested, setMoneyRequested] = useState<"reserve_payout" | null>(null);

  if (session === null) {
    return null;
  }
  const superadmin = session.admin.role === "superadmin";
  const user = data.user;
  const payout = data.payout;

  return (
    <>
      <View style={{ gap: spacing.sm }}>
        <Text
          accessibilityRole="header"
          aria-level={2}
          style={[type.headline, { color: colors.label }]}
        >
          {user.email}
        </Text>
        {user.bannedAt !== null || user.deletedAt !== null ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
            {user.bannedAt !== null ? <Chip label="Bloqueada" tone="pending" /> : null}
            {user.deletedAt !== null ? <Chip label="Excluída" tone="pending" /> : null}
          </View>
        ) : null}
      </View>
      {feedback === null ? null : (
        <Notice tone="success" title={feedback.title} message={feedback.message} />
      )}
      <Card>
        <MaskedRow
          label="E-mail"
          masked={user.email}
          revealed={revealed.email}
          onReveal={() => setRevealTarget("email")}
        />
        <InfoRow label="Nome" value={user.name ?? "Sem nome"} />
        <InfoRow label="Tipo de conta" value={USER_ROLE_LABEL[user.role]} />
        <InfoRow label="Criada em" value={formatDateTime(user.createdAt)} />
        {user.bannedAt === null ? null : (
          <InfoRow label="Bloqueada em" value={formatDateTime(user.bannedAt)} />
        )}
        {user.banReason === null ? null : (
          <InfoRow label="Motivo do bloqueio" value={user.banReason} />
        )}
        {payout === null ? null : (
          <>
            <MaskedRow
              label="CPF"
              masked={payout.cpf}
              revealed={revealed.cpf}
              onReveal={() => setRevealTarget("cpf")}
            />
            {payout.pixKey === null ? null : (
              <MaskedRow
                label="Chave Pix"
                masked={payout.pixKey}
                revealed={revealed.pixKey}
                onReveal={() => setRevealTarget("pixKey")}
              />
            )}
          </>
        )}
      </Card>
      <View style={{ gap: spacing.sm }}>
        <Button
          label="Mandar link de senha"
          variant="secondary"
          onPress={() => setResetOpen(true)}
        />
        {superadmin ? (
          moneyRequested === "reserve_payout" ? (
            <MoneyRequestConfirmation />
          ) : (
            <Button
              label="Pagar do fundo de reserva"
              variant="secondary"
              onPress={() => {
                setAmountReais("");
                setAmountError(undefined);
                setReserveOpen(true);
              }}
            />
          )
        ) : null}
        {/* A banned account cannot be banned again (409): hide the action once it is done. */}
        {superadmin && user.bannedAt === null ? (
          <Button label="Bloquear conta" variant="danger" onPress={() => setBanOpen(true)} />
        ) : null}
        {superadmin && payout !== null ? (
          <Button label="Liberar CPF" variant="danger" onPress={() => setReleaseCpfOpen(true)} />
        ) : null}
      </View>
      <DevicesSection devices={data.devices} canUnban={superadmin} onUnban={setUnbanTarget} />
      <View style={{ gap: spacing.md }}>
        <AdminSectionHeading title="Cargas" />
        {data.loads.length === 0 ? (
          <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhuma carga.</Text>
        ) : (
          <Card padded={false}>
            {data.loads.map((load, index) => (
              <ListRow
                key={load.id}
                title={adminLoadTitle(load)}
                detail={`${adminLoadStatusLabel(load)} · ${formatDateTime(load.createdAt)}`}
                action="Ver carga"
                divided={index > 0}
                onPress={() =>
                  router.push({ pathname: "/admin/loads/[id]", params: { id: load.id } })
                }
              />
            ))}
          </Card>
        )}
      </View>
      {data.wallet === null ? null : <WalletSection wallet={data.wallet} />}
      {data.credit === null ? null : <CreditSection credit={data.credit} />}
      <View style={{ gap: spacing.md }}>
        <AdminSectionHeading title="Alertas de fraude" />
        <FraudFlagsList flags={data.fraudFlags} />
      </View>
      {reserveOpen ? (
        <ReasonDialog
          title="Pagar do fundo de reserva"
          message={RESERVE_PAYOUT_MESSAGE}
          confirmLabel="Pagar do fundo de reserva"
          busyLabel="Enviando…"
          onCancel={() => setReserveOpen(false)}
          validate={() => {
            const cents = parseReaisToCents(amountReais);
            if (cents === null) {
              setAmountError("Digite um valor em reais, como 30,00.");
              return false;
            }
            if (cents < 1) {
              setAmountError("O valor mínimo é R$ 0,01.");
              return false;
            }
            if (cents > RULES.RESERVE_PAYOUT_MAX_CENTS) {
              setAmountError(`O valor máximo é ${formatCents(RULES.RESERVE_PAYOUT_MAX_CENTS)}.`);
              return false;
            }
            setAmountError(undefined);
            return true;
          }}
          onSubmit={(reason) =>
            adminApi.createMoneyRequest(api, session.token, {
              kind: "reserve_payout",
              reason,
              userId: id,
              // `validate` runs before submit and only lets valid amounts through.
              amountCents: parseReaisToCents(amountReais) ?? 0,
            })
          }
          onDone={() => {
            setReserveOpen(false);
            setMoneyRequested("reserve_payout");
          }}
        >
          <TextField
            label="Valor (R$)"
            description={`De ${formatCents(1)} a ${formatCents(RULES.RESERVE_PAYOUT_MAX_CENTS)}.`}
            value={amountReais}
            onChangeText={(text) => {
              setAmountReais(text);
              setAmountError(undefined);
            }}
            error={amountError}
            keyboardType="decimal-pad"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </ReasonDialog>
      ) : null}
      {revealTarget === null ? null : (
        <ReasonDialog
          title={`Revelar ${REVEAL_FIELD_LABEL[revealTarget]}`}
          message="O valor claro aparece na tela e a revelação fica registrada."
          confirmLabel="Revelar"
          busyLabel="Revelando…"
          onCancel={() => setRevealTarget(null)}
          onSubmit={(reason) =>
            adminApi.revealField(api, session.token, id, { field: revealTarget, reason })
          }
          onDone={(result) => {
            setRevealed((current) => ({ ...current, [result.field]: result.value }));
            setRevealTarget(null);
          }}
        />
      )}
      {resetOpen ? (
        <ReasonDialog
          title="Mandar link de senha"
          message="A pessoa recebe o link de redefinir a senha no e-mail da conta."
          confirmLabel="Mandar link"
          busyLabel="Enviando…"
          onCancel={() => setResetOpen(false)}
          onSubmit={(reason) => adminApi.passwordReset(api, session.token, id, { reason })}
          onDone={() => {
            setResetOpen(false);
            setFeedback({
              title: "Link enviado",
              message: "O link de redefinir a senha foi enviado.",
            });
          }}
        />
      ) : null}
      {banOpen ? (
        <ReasonDialog
          title="Bloquear conta"
          message={BAN_MESSAGE}
          confirmLabel="Bloquear conta"
          busyLabel="Bloqueando…"
          destructive
          onCancel={() => setBanOpen(false)}
          onSubmit={(reason) => adminApi.banUser(api, session.token, id, { reason })}
          onDone={(result) => {
            setBanOpen(false);
            replace({
              ...data,
              user: { ...data.user, bannedAt: result.bannedAt, banReason: result.banReason },
              // The ban blocks every device seen in the last 90 days, which is the whole list.
              devices: data.devices.map((device) => ({ ...device, banned: true })),
            });
            setFeedback({
              title: "Conta bloqueada",
              message: "A pessoa saiu de todos os aparelhos e não entra mais.",
            });
          }}
        />
      ) : null}
      {releaseCpfOpen ? (
        <ReasonDialog
          title="Liberar CPF"
          message={RELEASE_CPF_MESSAGE}
          confirmLabel="Liberar CPF"
          busyLabel="Liberando…"
          destructive
          onCancel={() => setReleaseCpfOpen(false)}
          onSubmit={(reason) => adminApi.releaseCpf(api, session.token, id, { reason })}
          onDone={() => {
            setReleaseCpfOpen(false);
            replace({ ...data, payout: null });
            setFeedback({
              title: "CPF liberado",
              message: "A conta perdeu o CPF e a chave Pix. Outra pessoa já pode cadastrar o CPF.",
            });
          }}
        />
      ) : null}
      {unbanTarget === null ? null : (
        <ReasonDialog
          title="Desbloquear aparelho"
          message="O aparelho deixa de ser recusado no cadastro e no login. O desbloqueio fica registrado."
          confirmLabel="Desbloquear aparelho"
          busyLabel="Desbloqueando…"
          onCancel={() => setUnbanTarget(null)}
          onSubmit={(reason) =>
            adminApi.unbanDevice(api, session.token, id, unbanTarget.installationIdShort, {
              reason,
            })
          }
          onDone={() => {
            const target = unbanTarget;
            setUnbanTarget(null);
            replace({
              ...data,
              devices: data.devices.map((device) =>
                device.installationIdShort === target.installationIdShort
                  ? { ...device, banned: false }
                  : device,
              ),
            });
            setFeedback({
              title: "Aparelho desbloqueado",
              message: "O aparelho pode entrar de novo.",
            });
          }}
        />
      )}
    </>
  );
}

function DevicesSection({
  devices,
  canUnban,
  onUnban,
}: {
  devices: AdminUserDetailResponse["devices"];
  canUnban: boolean;
  onUnban(device: AdminUserDevice): void;
}) {
  return (
    <View style={{ gap: spacing.md }}>
      <AdminSectionHeading title="Aparelhos" />
      {devices.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Nenhum aparelho visto nos últimos 90 dias.
        </Text>
      ) : (
        <Card padded={false}>
          {devices.map((device, index) => (
            <View
              key={`${device.installationIdShort}-${device.firstSeenAt}`}
              style={{
                gap: spacing.xxs,
                paddingVertical: spacing.md - 4,
                paddingHorizontal: spacing.md - 2,
                borderTopWidth: index > 0 ? 1 : 0,
                borderTopColor: colors.separator,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: spacing.sm,
                }}
              >
                <Text style={[type.callout, { color: colors.label, fontWeight: "700" }]}>
                  {`${devicePlatformLabel(device.platform)} · ${device.installationIdShort}`}
                </Text>
                {device.banned ? <Chip label="Bloqueado" tone="pending" /> : null}
              </View>
              <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
                {`Sistema: ${device.osVersion ?? "—"} · App: ${device.appVersion ?? "—"}`}
              </Text>
              <Text style={[type.footnote, { color: colors.secondaryLabel }]}>
                {`Primeira vez: ${formatDateTime(device.firstSeenAt)} · Última vez: ${formatDateTime(device.lastSeenAt)}`}
              </Text>
              {device.banned && canUnban ? (
                <View style={{ flexDirection: "row", paddingTop: spacing.xs }}>
                  <Button
                    label="Desbloquear aparelho"
                    variant="secondary"
                    onPress={() => onUnban(device)}
                  />
                </View>
              ) : null}
            </View>
          ))}
        </Card>
      )}
    </View>
  );
}

function WalletSection({ wallet }: { wallet: AdminWallet }) {
  return (
    <View style={{ gap: spacing.md }}>
      <AdminSectionHeading title="Carteira" />
      <Card>
        <InfoRow label="Disponível" value={formatCents(wallet.availableCents)} />
        <InfoRow label="Em espera" value={formatCents(wallet.pendingCents)} />
        <InfoRow label="Previsto" value={formatCents(wallet.expectedCents)} />
        <InfoRow label="Taxa do saque" value={formatCents(wallet.feeCents)} />
        <InfoRow label="E-mail confirmado" value={wallet.emailVerified ? "Sim" : "Não"} />
        {wallet.blockedUntil === null ? null : (
          <InfoRow label="Saque liberado em" value={formatDateTime(wallet.blockedUntil)} />
        )}
      </Card>
      {wallet.entries.length === 0 ? null : (
        <Card padded={false}>
          {wallet.entries.map((entry, index) => (
            <ListRow
              key={entry.id}
              title={WALLET_ENTRY_LABEL[entry.kind]}
              detail={formatDateTime(entry.createdAt)}
              figure={formatCents(entry.amountCents)}
              divided={index > 0}
            />
          ))}
        </Card>
      )}
      {wallet.withdrawals.length === 0 ? null : (
        <Card padded={false}>
          {wallet.withdrawals.map((withdrawal, index) => (
            <ListRow
              key={withdrawal.id}
              title={`Saque · ${WITHDRAWAL_STATUS_LABEL[withdrawal.status]}`}
              detail={formatDateTime(withdrawal.createdAt)}
              figure={formatCents(withdrawal.amountCents)}
              divided={index > 0}
            />
          ))}
        </Card>
      )}
    </View>
  );
}

function CreditSection({ credit }: { credit: ShipperCredits }) {
  return (
    <View style={{ gap: spacing.md }}>
      <AdminSectionHeading title="Crédito" />
      <Card>
        <InfoRow label="Saldo de crédito" value={formatCents(credit.balanceCents)} />
      </Card>
      {credit.entries.length === 0 ? null : (
        <Card padded={false}>
          {credit.entries.map((entry, index) => (
            <ListRow
              key={entry.id}
              title={CREDIT_ENTRY_LABEL[entry.kind]}
              detail={formatDateTime(entry.createdAt)}
              figure={formatCents(entry.amountCents)}
              divided={index > 0}
            />
          ))}
        </Card>
      )}
    </View>
  );
}
