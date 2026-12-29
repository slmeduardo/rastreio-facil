import {
  type AdminLoadDetailResponse,
  type AdminLoadMoneyActions,
  type AdminLoadPointsResponse,
  type AdminPix,
  type AdminReceiptResponse,
  formatCents,
  RULES,
} from "@rastreio/shared";
import { useCanGoBack, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Image, Text, View } from "react-native";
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
import { FilterChips } from "@/components/ui/filter-chips";
import { ListRow } from "@/components/ui/list-row";
import { Notice } from "@/components/ui/notice";
import { colors, spacing, type } from "@/theme";
import {
  adminLoadStatusLabel,
  adminLoadTitle,
  formatDateTime,
  PIX_CHARGE_STATUS_LABEL,
  PIX_PAYMENT_DISPOSITION_LABEL,
  PIX_REVERSAL_ORIGIN_LABEL,
  PIX_REVERSAL_REASON_LABEL,
  TIMELINE_LABEL,
} from "./admin-format";
import { useAdmin } from "./admin-session";
import { AdminSectionHeading, AdminShell } from "./admin-shell";
import { FraudFlagsList } from "./fraud-flags-list";
import { MoneyRequestConfirmation } from "./money-request-confirmation";
import { ReasonDialog } from "./reason-dialog";
import { useAdminQuery } from "./use-admin-query";

type LoadAction = "points" | "receipt";

type MoneyDialog =
  | { kind: "reward_hold" }
  | { kind: "pix_refund"; endToEndId: string; amountCents: number }
  | { kind: "credit_refund"; amountCents: number }
  | { kind: "outcome_correction" };

type MoneyRequested =
  | { kind: "reward_hold" }
  | { kind: "outcome_correction" }
  | { kind: "pix_refund"; endToEndId: string }
  | { kind: "credit_refund" };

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

/** `/admin/loads/[id]`: load, timeline, coverage, edits, flags, points and receipt. */
export function AdminLoadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AdminLoadDetail id={id} />;
}

function AdminLoadDetail({ id }: { id: string }) {
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const request = useCallback(
    (api: ApiClient, token: string) => adminApi.getLoad(api, token, id),
    [id],
  );
  const { data, error, reload } = useAdminQuery(request);
  const back = canGoBack ? () => router.back() : () => router.replace("/admin");
  return (
    <AdminShell heading="Carga" onBack={back}>
      {data === null && error === null ? <Loading /> : null}
      {error === null ? null : (
        <View style={{ gap: spacing.sm }}>
          <FormAlert message={messageForError(error)} />
          <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
        </View>
      )}
      {data === null ? null : <LoadedLoad id={id} data={data} />}
    </AdminShell>
  );
}

function PixSection({
  pix,
  paidAt,
  creditAppliedCents,
  priceCents,
  moneyActions,
  superadmin,
  moneyRequested,
  onRequestPixRefund,
  onRequestCreditRefund,
}: {
  pix: AdminPix | null;
  paidAt: string | null;
  creditAppliedCents: number;
  priceCents: number;
  moneyActions: AdminLoadMoneyActions;
  superadmin: boolean;
  moneyRequested: MoneyRequested | null;
  onRequestPixRefund(payment: { endToEndId: string; amountCents: number }): void;
  onRequestCreditRefund(amountCents: number): void;
}) {
  const emptyText =
    paidAt === null
      ? "Sem cobrança Pix."
      : creditAppliedCents >= priceCents
        ? "Paga só com crédito, sem Pix."
        : "Registros Pix não disponíveis.";
  return (
    <View style={{ gap: spacing.md }}>
      <AdminSectionHeading title="Pix" />
      {pix === null ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>{emptyText}</Text>
      ) : (
        <>
          {pix.returned ? <Notice tone="error" message="Pix devolvido pelo banco" /> : null}
          <Card>
            <InfoRow label="Status" value={PIX_CHARGE_STATUS_LABEL[pix.charge.status]} />
            <InfoRow label="Provedor" value={pix.charge.provider} />
            <InfoRow
              label="ID da cobrança no provedor"
              value={pix.charge.providerChargeId ?? "—"}
            />
            <InfoRow label="Valor base" value={formatCents(pix.charge.baseCents)} />
            <InfoRow label="Taxa" value={formatCents(pix.charge.feeCents)} />
            <InfoRow label="Total" value={formatCents(pix.charge.totalCents)} />
            <InfoRow label="Vencimento" value={formatDateTime(pix.charge.expiresAt)} />
            <InfoRow
              label="Pago em"
              value={pix.charge.paidAt === null ? "—" : formatDateTime(pix.charge.paidAt)}
            />
            <InfoRow label="Criada em" value={formatDateTime(pix.charge.createdAt)} />
          </Card>
          {pix.payments.length === 0 ? null : (
            <View style={{ gap: spacing.sm }}>
              <Text
                accessibilityRole="header"
                aria-level={3}
                style={[type.callout, { color: colors.secondaryLabel, fontWeight: "700" }]}
              >
                Pagamentos
              </Text>
              <Card padded={false}>
                {pix.payments.map((payment, index) => {
                  const refundable = superadmin
                    ? moneyActions.refundablePayments.find(
                        (item) => item.endToEndId === payment.endToEndId,
                      )
                    : undefined;
                  const refunded = payment.disposition !== "applied" && payment.refunded === true;
                  const refundRequested =
                    moneyRequested?.kind === "pix_refund" &&
                    moneyRequested.endToEndId === payment.endToEndId;
                  return (
                    <View
                      key={payment.endToEndId}
                      style={{
                        borderTopWidth: index > 0 ? 1 : 0,
                        borderTopColor: colors.separator,
                      }}
                    >
                      <ListRow
                        title={PIX_PAYMENT_DISPOSITION_LABEL[payment.disposition]}
                        detail={`Pago em ${
                          payment.paidAt === null ? "—" : formatDateTime(payment.paidAt)
                        } · Recebido em ${formatDateTime(payment.createdAt)} · ${payment.endToEndId}`}
                        figure={formatCents(payment.amountCents)}
                      />
                      {refunded || refundable !== undefined ? (
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            gap: spacing.sm,
                            paddingHorizontal: spacing.md - 2,
                            paddingBottom: spacing.sm,
                          }}
                        >
                          {refunded ? <Chip label="Devolvido" tone="ok" /> : null}
                          {refundable !== undefined && !refundRequested ? (
                            <Button
                              label="Devolver este Pix"
                              variant="secondary"
                              onPress={() => onRequestPixRefund(refundable)}
                            />
                          ) : null}
                        </View>
                      ) : null}
                      {refundRequested ? (
                        <View
                          style={{
                            paddingHorizontal: spacing.md - 2,
                            paddingBottom: spacing.sm,
                          }}
                        >
                          <MoneyRequestConfirmation />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
              </Card>
            </View>
          )}
          {superadmin && moneyActions.refundableCreditCents > 0 ? (
            <View style={{ gap: spacing.xs }}>
              <Text style={[type.callout, { color: colors.label }]}>
                {`Crédito a devolver por Pix: ${formatCents(moneyActions.refundableCreditCents)}`}
              </Text>
              {moneyRequested?.kind === "credit_refund" ? (
                <MoneyRequestConfirmation />
              ) : (
                <Button
                  label="Devolver crédito por Pix"
                  variant="secondary"
                  onPress={() => onRequestCreditRefund(moneyActions.refundableCreditCents)}
                />
              )}
            </View>
          ) : null}
          {pix.reversals.length === 0 ? null : (
            <View style={{ gap: spacing.sm }}>
              <Text
                accessibilityRole="header"
                aria-level={3}
                style={[type.callout, { color: colors.secondaryLabel, fontWeight: "700" }]}
              >
                Devoluções
              </Text>
              <Card padded={false}>
                {pix.reversals.map((reversal, index) => (
                  <ListRow
                    key={reversal.endToEndId}
                    title={PIX_REVERSAL_REASON_LABEL[reversal.reason]}
                    detail={`${PIX_REVERSAL_ORIGIN_LABEL[reversal.origin]} · ${formatDateTime(
                      reversal.createdAt,
                    )} · ${reversal.endToEndId}`}
                    figure={formatCents(reversal.amountCents)}
                    divided={index > 0}
                  />
                ))}
              </Card>
            </View>
          )}
          {pix.unreturnedExtraCents > 0 ? (
            <Text style={[type.callout, { color: colors.label }]}>
              {`Recebido a mais sem devolução: ${formatCents(pix.unreturnedExtraCents)}`}
            </Text>
          ) : null}
          {pix.medAmbiguous ? (
            <Text style={[type.callout, { color: colors.label }]}>
              Há MED nesta cobrança: confira no provedor qual pagamento voltou antes de devolver.
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

function LoadedLoad({ id, data }: { id: string; data: AdminLoadDetailResponse }) {
  const { api, session } = useAdmin();
  const [action, setAction] = useState<LoadAction | null>(null);
  const [points, setPoints] = useState<AdminLoadPointsResponse | null>(null);
  const [receipt, setReceipt] = useState<AdminReceiptResponse | null>(null);
  const [moneyDialog, setMoneyDialog] = useState<MoneyDialog | null>(null);
  const [moneyRequested, setMoneyRequested] = useState<MoneyRequested | null>(null);

  if (session === null) {
    return null;
  }
  const superadmin = session.admin.role === "superadmin";
  const moneyActions = data.moneyActions;
  const load = data.load;
  const coverage = data.coverage;
  const sourceLabel =
    coverage.source === null ? "—" : coverage.source === "points" ? "Pontos" : "Resumo";

  return (
    <>
      <View style={{ gap: spacing.sm }}>
        <Text
          accessibilityRole="header"
          aria-level={2}
          style={[type.headline, { color: colors.label }]}
        >
          {adminLoadTitle(load)}
        </Text>
        <Text style={[type.callout, { color: colors.secondaryLabel }]}>
          {adminLoadStatusLabel(load)}
        </Text>
      </View>

      <Card>
        <InfoRow label="Situação" value={adminLoadStatusLabel(load)} />
        <InfoRow label="Coleta" value={load.pickup.address} />
        <InfoRow label="Entrega" value={load.dropoff.address} />
        <InfoRow label="Criada em" value={formatDateTime(load.createdAt)} />
        {load.paidAt === null ? null : (
          <InfoRow label="Paga em" value={formatDateTime(load.paidAt)} />
        )}
        {load.trackingStartedAt === null ? null : (
          <InfoRow label="Rastreio iniciado em" value={formatDateTime(load.trackingStartedAt)} />
        )}
        {load.closedAt === null ? null : (
          <InfoRow label="Encerrada em" value={formatDateTime(load.closedAt)} />
        )}
        <InfoRow label="Preço da carga" value={formatCents(load.priceCents)} />
        <InfoRow label="Prêmio do motorista" value={formatCents(load.driverRewardCents)} />
        <InfoRow label="Parte da plataforma" value={formatCents(load.platformShareCents)} />
        <InfoRow label="Crédito usado" value={formatCents(load.creditAppliedCents)} />
        <InfoRow label="Embarcador" value={data.shipper.email} />
        <InfoRow label="Motorista" value={data.driver?.email ?? "Sem motorista"} />
      </Card>

      {superadmin && (moneyActions.rewardHoldOpen || moneyActions.canCorrectOutcome) ? (
        <View style={{ gap: spacing.md }}>
          <AdminSectionHeading title="Ações de dinheiro" />
          <View style={{ gap: spacing.sm }}>
            {moneyActions.rewardHoldOpen ? (
              moneyRequested?.kind === "reward_hold" ? (
                <MoneyRequestConfirmation />
              ) : (
                <Button
                  label="Decidir análise"
                  variant="secondary"
                  onPress={() => setMoneyDialog({ kind: "reward_hold" })}
                />
              )
            ) : null}
            {moneyActions.canCorrectOutcome ? (
              moneyRequested?.kind === "outcome_correction" ? (
                <MoneyRequestConfirmation />
              ) : (
                <Button
                  label="Corrigir: entrega comprovada"
                  variant="secondary"
                  onPress={() => setMoneyDialog({ kind: "outcome_correction" })}
                />
              )
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={{ gap: spacing.md }}>
        <AdminSectionHeading title="Linha do tempo" />
        {data.timeline.length === 0 ? (
          <Text style={[type.body, { color: colors.secondaryLabel }]}>Nenhum evento.</Text>
        ) : (
          <Card padded={false}>
            {data.timeline.map((event, index) => (
              <ListRow
                key={`${event.kind}-${event.at}`}
                title={
                  event.kind === "closed" ? adminLoadStatusLabel(load) : TIMELINE_LABEL[event.kind]
                }
                detail={formatDateTime(event.at)}
                divided={index > 0}
              />
            ))}
          </Card>
        )}
      </View>

      <PixSection
        pix={data.pix}
        paidAt={load.paidAt}
        creditAppliedCents={load.creditAppliedCents}
        priceCents={load.priceCents}
        moneyActions={moneyActions}
        superadmin={superadmin}
        moneyRequested={moneyRequested}
        onRequestPixRefund={(payment) =>
          setMoneyDialog({
            kind: "pix_refund",
            endToEndId: payment.endToEndId,
            amountCents: payment.amountCents,
          })
        }
        onRequestCreditRefund={(amountCents) =>
          setMoneyDialog({ kind: "credit_refund", amountCents })
        }
      />

      <View style={{ gap: spacing.md }}>
        <AdminSectionHeading title="Cobertura" />
        <Card>
          <InfoRow
            label="Cobertura"
            value={coverage.coveragePercent === null ? "—" : `${coverage.coveragePercent}%`}
          />
          <InfoRow label="Pontos guardados" value={String(coverage.pointCount)} />
          <InfoRow label="Pontos simulados" value={String(coverage.mockedCount)} />
          <InfoRow
            label="Primeiro ponto"
            value={
              coverage.firstRecordedAt === null ? "—" : formatDateTime(coverage.firstRecordedAt)
            }
          />
          <InfoRow
            label="Último ponto"
            value={coverage.lastRecordedAt === null ? "—" : formatDateTime(coverage.lastRecordedAt)}
          />
          <InfoRow
            label="Distância"
            value={coverage.distanceMeters === null ? "—" : `${coverage.distanceMeters} m`}
          />
          <InfoRow label="Origem" value={sourceLabel} />
        </Card>
      </View>

      <View style={{ gap: spacing.md }}>
        <AdminSectionHeading title="Correções de endereço" />
        {data.addressEdits.length === 0 ? (
          <Text style={[type.body, { color: colors.secondaryLabel }]}>
            Nenhuma correção de endereço.
          </Text>
        ) : (
          <Card padded={false}>
            {data.addressEdits.map((edit, index) => (
              <ListRow
                key={`${edit.field}-${edit.at}`}
                title={edit.field === "pickup" ? "Coleta" : "Entrega"}
                detail={`${edit.from.address} → ${edit.to.address} · ${formatDateTime(edit.at)}`}
                divided={index > 0}
              />
            ))}
          </Card>
        )}
      </View>

      <View style={{ gap: spacing.md }}>
        <AdminSectionHeading title="Canhoto" />
        {data.receipt === null ? (
          <Text style={[type.body, { color: colors.secondaryLabel }]}>Carga sem canhoto.</Text>
        ) : (
          <Card>
            <InfoRow label="Fotografado em" value={formatDateTime(data.receipt.takenAt)} />
            <InfoRow label="Tamanho" value={`${Math.round(data.receipt.sizeBytes / 1024)} KB`} />
            <InfoRow label="Localização simulada" value={data.receipt.isMocked ? "Sim" : "Não"} />
            {data.receipt.photoDeletedAt === null ? null : (
              <InfoRow
                label="Foto apagada em"
                value={formatDateTime(data.receipt.photoDeletedAt)}
              />
            )}
          </Card>
        )}
      </View>

      <View style={{ gap: spacing.sm }}>
        <Button label="Ver pontos" variant="secondary" onPress={() => setAction("points")} />
        {data.receipt === null ? null : (
          <Button label="Ver canhoto" variant="secondary" onPress={() => setAction("receipt")} />
        )}
      </View>

      {points === null ? null : (
        <View style={{ gap: spacing.md }}>
          <AdminSectionHeading title="Pontos de GPS" />
          {points.points.length > 0 ? (
            <Card padded={false}>
              {points.points.map((point, index) => (
                <ListRow
                  key={`${point.recordedAt}-${point.lat}-${point.lng}`}
                  title={formatDateTime(point.recordedAt)}
                  detail={`${point.lat}, ${point.lng}${point.isMocked ? " · simulada" : ""}${
                    point.accuracyMeters === null ? "" : ` · ±${point.accuracyMeters} m`
                  }`}
                  divided={index > 0}
                />
              ))}
            </Card>
          ) : points.summary === null ? (
            <Text style={[type.body, { color: colors.secondaryLabel }]}>
              Nenhum ponto guardado.
            </Text>
          ) : (
            <Card>
              <InfoRow label="Resumo da rota" value={`${points.summary.pointCount} pontos`} />
              <InfoRow label="Distância" value={`${points.summary.distanceMeters} m`} />
              <InfoRow label="Pontos simulados" value={String(points.summary.mockedCount)} />
            </Card>
          )}
        </View>
      )}

      {receipt === null ? null : (
        <View style={{ gap: spacing.sm }}>
          <AdminSectionHeading title="Foto do canhoto" />
          <Text style={[type.callout, { color: colors.secondaryLabel }]}>
            Canhoto fotografado em {formatDateTime(receipt.takenAt)}
          </Text>
          <Image
            accessibilityLabel="Foto do canhoto"
            source={{ uri: `data:image/jpeg;base64,${receipt.photoBase64}` }}
            resizeMode="contain"
            style={{ width: "100%", aspectRatio: 3 / 4 }}
          />
        </View>
      )}

      <View style={{ gap: spacing.md }}>
        <AdminSectionHeading title="Alertas de fraude" />
        <FraudFlagsList flags={data.fraudFlags} />
      </View>

      {moneyDialog?.kind === "reward_hold" ? (
        <RewardHoldDialog
          loadId={id}
          onCancel={() => setMoneyDialog(null)}
          onDone={() => {
            setMoneyDialog(null);
            setMoneyRequested({ kind: "reward_hold" });
          }}
        />
      ) : null}
      {moneyDialog?.kind === "pix_refund" ? (
        <ReasonDialog
          title="Devolver este Pix"
          message={`O Pix de ${formatCents(moneyDialog.amountCents)} volta para quem pagou depois da aprovação de outro superadmin.`}
          confirmLabel="Pedir devolução"
          busyLabel="Enviando…"
          onCancel={() => setMoneyDialog(null)}
          onSubmit={(reason) =>
            adminApi.createMoneyRequest(api, session.token, {
              kind: "pix_refund",
              reason,
              paymentEndToEndId: moneyDialog.endToEndId,
            })
          }
          onDone={() => {
            setMoneyRequested({ kind: "pix_refund", endToEndId: moneyDialog.endToEndId });
            setMoneyDialog(null);
          }}
        />
      ) : null}
      {moneyDialog?.kind === "credit_refund" ? (
        <ReasonDialog
          title="Devolver crédito por Pix"
          message={`O crédito de ${formatCents(moneyDialog.amountCents)} será devolvido por Pix ao embarcador depois da aprovação de outro superadmin.`}
          confirmLabel="Pedir devolução"
          busyLabel="Enviando…"
          onCancel={() => setMoneyDialog(null)}
          onSubmit={(reason) =>
            adminApi.createMoneyRequest(api, session.token, {
              kind: "credit_refund",
              reason,
              loadId: id,
            })
          }
          onDone={() => {
            setMoneyDialog(null);
            setMoneyRequested({ kind: "credit_refund" });
          }}
        />
      ) : null}
      {moneyDialog?.kind === "outcome_correction" ? (
        <ReasonDialog
          title="Corrigir: entrega comprovada"
          message="A carga continua não comprovada, mas o motorista recebe o prêmio depois da aprovação de outro superadmin."
          confirmLabel="Pedir correção"
          busyLabel="Enviando…"
          onCancel={() => setMoneyDialog(null)}
          onSubmit={(reason) =>
            adminApi.createMoneyRequest(api, session.token, {
              kind: "outcome_correction",
              reason,
              loadId: id,
            })
          }
          onDone={() => {
            setMoneyDialog(null);
            setMoneyRequested({ kind: "outcome_correction" });
          }}
        />
      ) : null}

      {action === "points" ? (
        <ReasonDialog
          title="Ver pontos"
          message="Os pontos de GPS ficam registrados no histórico do painel."
          confirmLabel="Ver pontos"
          busyLabel="Carregando…"
          onCancel={() => setAction(null)}
          onSubmit={(reason) => adminApi.loadPoints(api, session.token, id, { reason })}
          onDone={(result) => {
            setPoints(result);
            setAction(null);
          }}
        />
      ) : null}

      {action === "receipt" ? (
        <ReasonDialog
          title="Ver canhoto"
          message="A foto do canhoto fica registrada no histórico do painel."
          confirmLabel="Ver canhoto"
          busyLabel="Baixando…"
          onCancel={() => setAction(null)}
          onSubmit={(reason) => adminApi.loadReceipt(api, session.token, id, { reason })}
          onDone={(result) => {
            setReceipt(result);
            setAction(null);
          }}
        />
      ) : null}
    </>
  );
}

function RewardHoldDialog({
  loadId,
  onCancel,
  onDone,
}: {
  loadId: string;
  onCancel(): void;
  onDone(): void;
}) {
  const { api, session } = useAdmin();
  const [decision, setDecision] = useState<"release" | "forfeit">("release");
  const [driverMessage, setDriverMessage] = useState("");
  const [driverMessageError, setDriverMessageError] = useState<string | undefined>(undefined);
  if (session === null) {
    return null;
  }
  const token = session.token;
  const maxLength = RULES.MONEY_REQUEST_DRIVER_MESSAGE_MAX_LENGTH;
  return (
    <ReasonDialog
      title="Decidir análise do prêmio"
      message="A decisão libera ou retém o prêmio do motorista depois da aprovação de outro superadmin."
      confirmLabel="Pedir decisão"
      busyLabel="Enviando…"
      onCancel={onCancel}
      validate={() => {
        if (decision !== "forfeit") {
          setDriverMessageError(undefined);
          return true;
        }
        const trimmed = driverMessage.trim();
        if (trimmed.length === 0) {
          setDriverMessageError("Escreva a mensagem ao motorista.");
          return false;
        }
        if (trimmed.length > maxLength) {
          setDriverMessageError(`A mensagem pode ter até ${maxLength} caracteres.`);
          return false;
        }
        setDriverMessageError(undefined);
        return true;
      }}
      onSubmit={(reason) =>
        adminApi.createMoneyRequest(api, token, {
          kind: "reward_hold_decision",
          reason,
          loadId,
          decision,
          ...(decision === "forfeit" ? { driverMessage: driverMessage.trim() } : {}),
        })
      }
      onDone={onDone}
    >
      <FilterChips
        label="Decisão"
        options={[
          { id: "release", label: "Liberar" },
          { id: "forfeit", label: "Reter" },
        ]}
        value={decision}
        onChange={(id) => {
          setDecision(id === "forfeit" ? "forfeit" : "release");
          setDriverMessageError(undefined);
        }}
      />
      {decision === "forfeit" ? (
        <TextField
          label="Mensagem ao motorista"
          description={`Até ${maxLength} caracteres.`}
          value={driverMessage}
          onChangeText={(text) => {
            setDriverMessage(text);
            setDriverMessageError(undefined);
          }}
          error={driverMessageError}
          multiline
          autoCapitalize="sentences"
          autoCorrect={false}
        />
      ) : null}
    </ReasonDialog>
  );
}
