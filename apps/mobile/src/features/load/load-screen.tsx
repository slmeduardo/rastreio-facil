import { formatCents, type Load } from "@rastreio/shared";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Text } from "react-native";
import type { ApiClient, RequestScope } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { colors, type } from "@/theme";
import { loadStatusLabel } from "./load-status";

export const LOAD_POLL_MS = 5_000;

/** Only a load waiting for its Pix changes on its own while the shipper watches. */
const pollWhileUnpaid = (load: Load) => (load.status === "awaiting_payment" ? LOAD_POLL_MS : null);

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
  const { api, accountScope } = useAuth();
  const request = useCallback(
    (client: ApiClient, scope: RequestScope) => loadApi.getLoad(client, scope, id),
    [id],
  );
  const { data: load, error, reload } = useApiQuery(request, pollWhileUnpaid);
  const simulation = useSubmit<undefined>();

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

  const failure = simulation.error ?? error;
  const line = [type.body, { color: colors.label }];

  return (
    <ContentPage title="Carga">
      {load === null ? null : (
        <>
          <Text style={[type.title, { color: colors.label }]}>{loadStatusLabel(load)}</Text>
          <Text style={line}>Coleta: {load.pickup.address}</Text>
          <Text style={line}>Entrega: {load.dropoff.address}</Text>
          <Text style={line}>Preço da carga: {formatCents(load.priceCents)}</Text>
          {load.status === "awaiting_payment" && load.pix !== null ? (
            <PixPayment pix={load.pix} />
          ) : null}
        </>
      )}
      <FormAlert message={failure === null ? null : messageForSignedInAction(failure)} />
      {load === null && error !== null ? (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      ) : null}
      {__DEV__ && load?.status === "awaiting_payment" ? (
        <SubmitButton
          label="Simular pagamento"
          busyLabel="Pagando…"
          busy={simulation.busy}
          disabled={simulation.coolingDown}
          onPress={() => void simulate()}
        />
      ) : null}
    </ContentPage>
  );
}

function PixPayment({ pix }: { pix: NonNullable<Load["pix"]> }) {
  const [copied, setCopied] = useState(false);
  const code = pix.copyPasteCode;
  const clipboard = process.env.EXPO_OS === "web" ? globalThis.navigator?.clipboard : undefined;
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
      {clipboard === undefined ? null : (
        <SubmitButton
          label={copied ? "Código copiado" : "Copiar código"}
          busyLabel="Copiando…"
          onPress={() =>
            void clipboard.writeText(code).then(
              () => setCopied(true),
              () => setCopied(false), // refused: the text above stays selectable
            )
          }
        />
      )}
    </>
  );
}
