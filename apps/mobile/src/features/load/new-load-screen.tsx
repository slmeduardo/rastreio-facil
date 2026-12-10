import { formatCents, type Load, type LoadQuote, type Place } from "@rastreio/shared";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Text } from "react-native";
import type { ClientError } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { colors, type } from "@/theme";
import { PlaceSearch } from "./place-search";

export const CREATION_UNCONFIRMED =
  "Não foi possível confirmar se a carga foi criada. Tente de novo: ela não é criada em duplicidade.";

/** True when the load may have been created anyway. */
function outcomeUnknown(error: ClientError): boolean {
  if (error.kind !== "api") {
    return true;
  }
  // `pix_unavailable` is a 503 that undoes the load.
  return error.status >= 500 && error.error.code !== "pix_unavailable";
}

/** Nova carga (rules 4.2 and 5.1): pickup and dropoff by search, then the price before paying. */
export function NewLoadScreen() {
  const [pickup, setPickup] = useState<Place | null>(null);
  const [dropoff, setDropoff] = useState<Place | null>(null);
  return (
    <ContentPage title="Nova carga">
      <PlaceSearch label="Coleta" selected={pickup} onSelect={setPickup} />
      <PlaceSearch label="Entrega" selected={dropoff} onSelect={setDropoff} />
      {pickup !== null && dropoff !== null ? <Checkout pickup={pickup} dropoff={dropoff} /> : null}
    </ContentPage>
  );
}

/** Unmounts when a place changes, so a `requestId` is never reused for other addresses. */
function Checkout({ pickup, dropoff }: { pickup: Place; dropoff: Place }) {
  const { api, accountScope } = useAuth();
  const quote = useApiQuery(loadApi.getQuote);
  const submit = useSubmit<Load>();
  const requestId = useRef<string | null>(null);

  async function send({ pixTotalCents }: LoadQuote): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await submit.submit(() => {
      requestId.current ??= crypto.randomUUID();
      return loadApi.createLoad(api, scope, {
        requestId: requestId.current,
        pickup: { address: pickup.label, lat: pickup.lat, lng: pickup.lng },
        dropoff: { address: dropoff.label, lat: dropoff.lat, lng: dropoff.lng },
        expectedPixTotalCents: pixTotalCents,
      });
    });
    if (result === null) {
      return;
    }
    if (result.ok) {
      router.replace({ pathname: "/loads/[id]", params: { id: result.data.id } });
      return;
    }
    if (!outcomeUnknown(result.error)) {
      requestId.current = null;
    }
    if (result.error.kind === "api" && result.error.error.code === "quote_changed") {
      quote.reload();
    }
  }

  const failure = submit.error ?? quote.error;
  const message =
    failure === null
      ? null
      : submit.error !== null && outcomeUnknown(submit.error)
        ? CREATION_UNCONFIRMED
        : messageForSignedInAction(failure);
  const data = quote.data;
  const line = [type.body, { color: colors.label }];

  return (
    <>
      {data === null ? null : (
        <>
          <Text style={line}>Preço da carga: {formatCents(data.priceCents)}</Text>
          {data.creditAppliedCents > 0 ? (
            <Text style={line}>Crédito usado: {formatCents(data.creditAppliedCents)}</Text>
          ) : null}
          <Text style={line}>Taxa do Pix: {formatCents(data.pixFeeCents)}</Text>
          <Text style={[type.title, { color: colors.label }]}>
            Total no Pix: {formatCents(data.pixTotalCents)}
          </Text>
        </>
      )}
      {data === null && quote.error === null ? <Loading /> : null}
      <FormAlert message={message} />
      {data === null ? (
        quote.error === null ? null : (
          <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={quote.reload} />
        )
      ) : (
        <SubmitButton
          label={data.pixTotalCents === 0 ? "Pagar com crédito" : "Gerar Pix"}
          busyLabel="Criando…"
          busy={submit.busy}
          disabled={submit.coolingDown}
          onPress={() => void send(data)}
        />
      )}
    </>
  );
}
