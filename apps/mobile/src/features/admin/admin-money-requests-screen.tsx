import {
  formatCents,
  type MoneyRequest,
  type MoneyRequestListResponse,
  type MoneyRequestTarget,
} from "@rastreio/shared";
import { Link, useCanGoBack, useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import * as adminApi from "@/api/admin-api";
import type { ApiClient, ApiResult } from "@/api/client";
import { messageForError } from "@/api/error-messages";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { Loading } from "@/components/loading";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Notice } from "@/components/ui/notice";
import { colors, spacing, TOUCH_TARGET, type } from "@/theme";
import {
  formatDateTime,
  MONEY_REQUEST_KIND_LABEL,
  MONEY_REQUEST_STATUS_LABEL,
} from "./admin-format";
import { useAdmin } from "./admin-session";
import { AdminShell } from "./admin-shell";
import { ReasonDialog } from "./reason-dialog";
import { useAdminQuery } from "./use-admin-query";

type MoneyRequestsPage = MoneyRequestListResponse & { currentAdminId: string };

type MoneyAction = {
  type: "approve" | "reject" | "cancel" | "execute";
  request: MoneyRequest;
};

const linkStyle = [
  type.body,
  {
    color: colors.tint,
    textDecorationLine: "underline" as const,
    minHeight: TOUCH_TARGET,
    lineHeight: TOUCH_TARGET,
  },
];

async function requestPage(api: ApiClient, token: string): Promise<ApiResult<MoneyRequestsPage>> {
  const [list, me] = await Promise.all([
    adminApi.moneyRequests(api, token),
    adminApi.me(api, token),
  ]);
  if (!list.ok) {
    return list;
  }
  if (!me.ok) {
    return me;
  }
  return { ok: true, data: { ...list.data, currentAdminId: me.data.id } };
}

function maskEndToEndId(endToEndId: string): string {
  return `***${endToEndId.slice(-4)}`;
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

function TargetView({ target }: { target: MoneyRequestTarget }) {
  if (target.loadId !== undefined) {
    return (
      <Link
        href={{ pathname: "/admin/loads/[id]", params: { id: target.loadId } }}
        style={linkStyle}
      >
        <Text>Ver carga</Text>
      </Link>
    );
  }
  if (target.userId !== undefined) {
    return (
      <Link
        href={{ pathname: "/admin/users/[id]", params: { id: target.userId } }}
        style={linkStyle}
      >
        <Text>Ver conta</Text>
      </Link>
    );
  }
  return (
    <Text selectable style={[type.body, { color: colors.label }]}>
      {target.paymentEndToEndId === undefined ? "—" : maskEndToEndId(target.paymentEndToEndId)}
    </Text>
  );
}

function actionCopy(action: MoneyAction): {
  title: string;
  message: string;
  confirmLabel: string;
  busyLabel: string;
  destructive: boolean;
  reasonRequired: boolean;
} {
  switch (action.type) {
    case "approve":
      return {
        title: "Aprovar pedido",
        message: "A aprovação executa o pedido na hora. O motivo é opcional.",
        confirmLabel: "Aprovar",
        busyLabel: "Aprovando…",
        destructive: false,
        reasonRequired: false,
      };
    case "reject":
      return {
        title: "Recusar pedido",
        message: "O pedido é recusado e nada muda no dinheiro. O motivo é obrigatório.",
        confirmLabel: "Recusar",
        busyLabel: "Recusando…",
        destructive: true,
        reasonRequired: true,
      };
    case "cancel":
      return {
        title: "Cancelar pedido",
        message: "O pedido é cancelado e nada muda no dinheiro. O motivo é obrigatório.",
        confirmLabel: "Cancelar",
        busyLabel: "Cancelando…",
        destructive: true,
        reasonRequired: true,
      };
    case "execute":
      return {
        title: "Executar pedido",
        message: "O pedido é executado agora e não pode ser desfeito.",
        confirmLabel: "Executar",
        busyLabel: "Executando…",
        destructive: false,
        reasonRequired: false,
      };
  }
}

/** `/admin/money-requests`: pending money actions first, then the newest 100 (Part 28). */
export function AdminMoneyRequestsScreen() {
  const { api, session } = useAdmin();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const { data, error, reload } = useAdminQuery(requestPage);
  const [action, setAction] = useState<MoneyAction | null>(null);
  if (session === null) {
    return null;
  }
  const token = session.token;
  const back = canGoBack ? () => router.back() : () => router.replace("/admin");

  function submitAction(selected: MoneyAction, reason: string): Promise<ApiResult<MoneyRequest>> {
    switch (selected.type) {
      case "approve":
        return adminApi.approveMoneyRequest(
          api,
          token,
          selected.request.id,
          reason.length === 0 ? {} : { reason },
        );
      case "reject":
        return adminApi.rejectMoneyRequest(api, token, selected.request.id, { reason });
      case "cancel":
        return adminApi.cancelMoneyRequest(api, token, selected.request.id, { reason });
      case "execute":
        return adminApi.executeMoneyRequest(api, token, selected.request.id);
    }
  }

  const copy = action === null ? null : actionCopy(action);
  return (
    <AdminShell heading="Pedidos de dinheiro" onBack={back}>
      {data === null && error === null ? <Loading /> : null}
      {error !== null ? (
        <View style={{ gap: spacing.sm }}>
          <FormAlert message={messageForError(error)} />
          <Button label="Tentar de novo" variant="secondary" onPress={reload} />
        </View>
      ) : null}
      {data === null ? null : data.requests.length === 0 ? (
        <Text style={[type.body, { color: colors.secondaryLabel }]}>
          Nenhum pedido de dinheiro.
        </Text>
      ) : (
        <View style={{ gap: spacing.md }}>
          {data.requests.map((request) => (
            <MoneyRequestCard
              key={request.id}
              request={request}
              currentAdminId={data.currentAdminId}
              superadminCount={data.superadminCount}
              onAction={setAction}
            />
          ))}
        </View>
      )}
      {action !== null && copy !== null ? (
        <ReasonDialog
          key={`${action.type}-${action.request.id}`}
          title={copy.title}
          message={copy.message}
          confirmLabel={copy.confirmLabel}
          busyLabel={copy.busyLabel}
          destructive={copy.destructive}
          reasonRequired={copy.reasonRequired}
          onCancel={() => setAction(null)}
          onSubmit={(reason) => submitAction(action, reason)}
          onDone={() => {
            setAction(null);
            reload();
          }}
        />
      ) : null}
    </AdminShell>
  );
}

function MoneyRequestCard({
  request,
  currentAdminId,
  superadminCount,
  onAction,
}: {
  request: MoneyRequest;
  currentAdminId: string;
  superadminCount: number;
  onAction(action: MoneyAction): void;
}) {
  const [now] = useState(() => Date.now());
  const pending = request.status === "pending";
  const isAuthor = request.requestedBy.id === currentAdminId;
  const canExecute =
    pending &&
    isAuthor &&
    request.notBefore !== null &&
    new Date(request.notBefore).getTime() <= now;
  return (
    <Card>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: spacing.sm,
        }}
      >
        <Text style={[type.callout, { color: colors.label, fontWeight: "700" }]}>
          {MONEY_REQUEST_KIND_LABEL[request.kind]}
        </Text>
        <Chip
          label={MONEY_REQUEST_STATUS_LABEL[request.status]}
          tone={pending ? "live" : request.status === "executed" ? "ok" : "pending"}
        />
      </View>
      <InfoRow label="Valor" value={formatCents(request.amountCents)} />
      <View style={{ gap: spacing.xxs }}>
        <Text style={[type.footnote, { color: colors.secondaryLabel, fontWeight: "600" }]}>
          Alvo
        </Text>
        <TargetView target={request.target} />
      </View>
      <InfoRow label="Autor" value={request.requestedBy.emailMasked} />
      <InfoRow label="Motivo" value={request.reason} />
      <InfoRow label="Criado em" value={formatDateTime(request.createdAt)} />
      {pending && superadminCount === 1 && request.notBefore !== null ? (
        <Notice
          message={`Só há um superadmin: o pedido pode ser executado por quem pediu depois de ${formatDateTime(request.notBefore)}.`}
        />
      ) : null}
      {pending ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
          {!isAuthor ? (
            <>
              <Button
                label="Aprovar"
                variant="secondary"
                onPress={() => onAction({ type: "approve", request })}
              />
              <Button
                label="Recusar"
                variant="secondary"
                onPress={() => onAction({ type: "reject", request })}
              />
            </>
          ) : null}
          <Button
            label="Cancelar"
            variant="secondary"
            onPress={() => onAction({ type: "cancel", request })}
          />
          {canExecute ? (
            <Button
              label="Executar"
              variant="secondary"
              onPress={() => onAction({ type: "execute", request })}
            />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}
