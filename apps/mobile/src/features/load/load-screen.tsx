import { formatCents, type Load, RULES } from "@rastreio/shared";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, Text } from "react-native";
import type { ApiClient, RequestScope } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { ConfirmAction } from "@/components/confirm-action";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { LinkButton } from "@/components/link-button";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { ShipperTracking } from "@/features/tracking/shipper-tracking";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { colors, type } from "@/theme";
import { loadTitle } from "./load-name";
import { LoadProgress } from "./load-progress";
import { loadStatusLabel } from "./load-status";
import { ReceiptView } from "./receipt-view";

export const LOAD_POLL_MS = 5_000;

export const LOAD_TRACKING_POLL_MS = 30_000;

/** While the shipper watches, a load changes by its Pix or by what its driver does. */
const pollWhileChanging = (load: Load) => {
  if (load.status === "awaiting_payment") {
    return LOAD_POLL_MS;
  }
  return ["paid", "linked", "tracking"].includes(load.status) ? LOAD_TRACKING_POLL_MS : null;
};

const formatDeadline = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

/** One load of the shipper: its situation and, while unpaid, the Pix (rule 4.2). */
export function LoadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ContentPage title="Carga">
      <LoadDetail id={id} />
    </ContentPage>
  );
}

/** The content of one load, without the page scroll. */
export function LoadDetail({ id }: { id: string }) {
  const { api, accountScope } = useAuth();
  const request = useCallback(
    (client: ApiClient, scope: RequestScope) => loadApi.getLoad(client, scope, id),
    [id],
  );
  const { data: load, error, reload } = useApiQuery(request, pollWhileChanging);
  const simulation = useSubmit<undefined>();
  const cancellation = useSubmit<Load>();
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const closing = useSubmit<Load>();
  const releasing = useSubmit<Load>();
  const [confirmingClose, setConfirmingClose] = useState(false);

  async function close(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await closing.submit(() => loadApi.closeLoad(api, scope, id));
    if (result !== null) {
      setConfirmingClose(false);
      reload();
    }
  }

  async function release(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await releasing.submit(() => loadApi.releaseDriver(api, scope, id));
    if (result !== null) {
      reload(); // also after a refusal: the load changed under the screen
    }
  }

  async function simulate(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await simulation.submit(() => loadApi.simulatePayment(api, scope, id));
    if (result?.ok) {
      reload();
    }
  }

  async function cancel(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await cancellation.submit(() => loadApi.cancelLoad(api, scope, id));
    if (result !== null) {
      setConfirmingCancel(false);
      reload(); // also after a refusal: the load changed under the screen
    }
  }

  const failure =
    releasing.error ?? closing.error ?? cancellation.error ?? simulation.error ?? error;
  const line = [type.body, { color: colors.label }];

  return (
    <>
      {load === null && error === null ? <Loading /> : null}
      {load === null ? null : (
        <>
          <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
            {loadTitle(load)}
          </Text>
          <Text style={[type.title, { color: colors.label }]}>{loadStatusLabel(load)}</Text>
          <LoadProgress load={load} />
          <Card>
            <Text style={line}>Coleta: {load.pickup.address}</Text>
            <Text style={line}>Entrega: {load.dropoff.address}</Text>
            <Text style={line}>Preço da carga: {formatCents(load.priceCents)}</Text>
          </Card>
          {load.status === "awaiting_payment" && load.pix !== null ? (
            <PixPayment pix={load.pix} />
          ) : null}
          {load.code === null ? null : <LoadCode code={load.code} />}
          {load.status === "paid" && load.code === null ? (
            <Text style={line}>
              Sem código disponível: não há mais troca de motorista. Cancele a carga para receber o
              valor em crédito.
            </Text>
          ) : null}
          {load.canReleaseDriver ? (
            <ConfirmAction
              label="Liberar motorista"
              consequences="O motorista sai da carga e um novo código é gerado. Só há uma troca por carga."
              confirmLabel="Confirmar liberação"
              busy={releasing.busy}
              disabled={releasing.coolingDown}
              onConfirm={() => void release()}
            />
          ) : null}
          {load.receiptTakenAt === undefined ? null : (
            <ReceiptView loadId={load.id} takenAt={load.receiptTakenAt} />
          )}
          {load.status !== "tracking" ? null : load.shipperClosedAt === undefined ? (
            <ShipperTracking loadId={load.id} />
          ) : (
            <Text style={line}>
              Carga encerrada. O resultado sai quando o celular do motorista enviar os dados, ou em
              até {RULES.SYNC_DEADLINE_HOURS} horas.
            </Text>
          )}
        </>
      )}
      <FormAlert message={failure === null ? null : messageForSignedInAction(failure)} />
      {load?.status !== "paid" && load?.status !== "linked" ? null : confirmingCancel ? (
        <>
          <Text style={line}>
            Ao cancelar, {formatCents(load.priceCents)} viram crédito para outra carga. A taxa do
            Pix não volta, e o crédito não pode ser sacado.
          </Text>
          <SubmitButton
            label="Confirmar cancelamento"
            busyLabel="Cancelando…"
            busy={cancellation.busy}
            disabled={cancellation.coolingDown}
            onPress={() => void cancel()}
            destructive
          />
          <SubmitButton
            label="Voltar"
            busyLabel="Voltar"
            variant="secondary"
            disabled={cancellation.busy}
            onPress={() => setConfirmingCancel(false)}
          />
        </>
      ) : (
        <SubmitButton
          label="Cancelar carga"
          busyLabel="Cancelando…"
          onPress={() => setConfirmingCancel(true)}
          destructive
          variant="secondary"
        />
      )}
      {load?.status !== "tracking" ||
      load.shipperClosedAt !== undefined ? null : confirmingClose ? (
        <>
          <Text style={line}>
            Encerrar confirma que você recebeu a carga e não pode ser desfeito. O rastreio termina
            agora, e a cobertura decide o resultado quando o celular do motorista enviar os dados.
          </Text>
          <SubmitButton
            label="Confirmar encerramento"
            busyLabel="Encerrando…"
            busy={closing.busy}
            disabled={closing.coolingDown}
            onPress={() => void close()}
            destructive
          />
          <SubmitButton
            label="Voltar"
            busyLabel="Voltar"
            variant="secondary"
            disabled={closing.busy}
            onPress={() => setConfirmingClose(false)}
          />
        </>
      ) : (
        <SubmitButton
          label="Encerrar carga"
          busyLabel="Encerrando…"
          onPress={() => setConfirmingClose(true)}
        />
      )}
      {load?.status === "closed" || load?.status === "payment_expired" ? (
        <LinkButton href="/loads/new" label="Criar nova carga" />
      ) : null}
      {load === null && error !== null ? (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      ) : null}
      {__DEV__ && load?.status === "awaiting_payment" ? (
        <SubmitButton
          label="Simular pagamento"
          variant="secondary"
          busyLabel="Pagando…"
          busy={simulation.busy}
          disabled={simulation.coolingDown}
          onPress={() => void simulate()}
        />
      ) : null}
    </>
  );
}

/** Copies on the web; elsewhere, and if refused, the text stays selectable. */
function CopyButton({ text, variant }: { text: string; variant?: "secondary" }) {
  const [copied, setCopied] = useState(false);
  const clipboard = process.env.EXPO_OS === "web" ? globalThis.navigator?.clipboard : undefined;
  return clipboard === undefined ? null : (
    <SubmitButton
      label={copied ? "Código copiado" : "Copiar código"}
      variant={variant}
      busyLabel="Copiando…"
      onPress={() =>
        void clipboard.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    />
  );
}

/** The code for the driver, to copy or send (rule 5.2). */
function LoadCode({ code }: { code: string }) {
  const shown = code.match(/.{1,4}/g)?.join("-") ?? code;
  const message = `Código da carga no Rastreio Fácil: ${shown}`;
  return (
    <>
      <Text style={[type.body, { color: colors.label }]}>Código para o motorista:</Text>
      <Text selectable style={[type.title, { color: colors.label }]}>
        {shown}
      </Text>
      <CopyButton text={shown} variant="secondary" />
      <SubmitButton
        label="Enviar pelo WhatsApp"
        busyLabel="Abrindo…"
        onPress={() => void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`)}
      />
    </>
  );
}

function PixPayment({ pix }: { pix: NonNullable<Load["pix"]> }) {
  const code = pix.copyPasteCode;
  const line = [type.body, { color: colors.label }];
  if (code === null) {
    return <Text style={line}>Gerando o Pix…</Text>;
  }
  return (
    <>
      <Text style={line}>
        Total no Pix: {formatCents(pix.totalCents)} (inclui taxa de {formatCents(pix.feeCents)})
      </Text>
      <Text style={line}>Pague até {formatDeadline(pix.expiresAt)}</Text>
      <Text style={line}>Pix copia e cola:</Text>
      <Text selectable style={[type.footnote, { color: colors.label }]}>
        {code}
      </Text>
      <CopyButton text={code} />
    </>
  );
}
