import {
  distanceMeters,
  formatCents,
  type Load,
  type LoadQuote,
  type Place,
  RULES,
} from "@rastreio/shared";
import { router, Stack } from "expo-router";
import { useRef, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import type { ClientError } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { useWideWeb } from "@/navigation/use-wide-web";
import { colors, FORM_MAX_WIDTH, spacing, type } from "@/theme";
import { formatKm } from "./load-row";
import { PlaceSearch } from "./place-search";
import { RoutePreview } from "./route-preview";

export const CREATION_UNCONFIRMED =
  "Não foi possível confirmar se a carga foi criada. Tente de novo: ela não é criada em duplicidade.";

const TITLE = "Nova carga";

/** True when the load may have been created anyway. */
function outcomeUnknown(error: ClientError): boolean {
  if (error.kind !== "api") {
    return true;
  }
  // `pix_unavailable` is a 503 that undoes the load.
  return error.status >= 500 && error.error.code !== "pix_unavailable";
}

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "baseline",
        justifyContent: "space-between",
        gap: spacing.sm,
      }}
    >
      <Text style={[type.body, { flexShrink: 1, color: colors.secondaryLabel }]}>{label}</Text>
      <Text style={[type.body, { color: colors.label, fontWeight: "700" }]}>{value}</Text>
    </View>
  );
}

/** Nova carga (rules 4.2 and 5.1): name, places (by search or map), distance and price before paying. */
export function NewLoadScreen() {
  const wideWeb = useWideWeb();
  const [name, setName] = useState("");
  const [pickup, setPickup] = useState<Place | null>(null);
  const [dropoff, setDropoff] = useState<Place | null>(null);

  const nameField = (
    <TextField
      label="Nome da carga (opcional)"
      value={name}
      onChangeText={setName}
      maxLength={RULES.LOAD_NAME_MAX_LENGTH}
      description="Por exemplo, NF 4821. O motorista também vê."
    />
  );
  const pickupField = (
    <PlaceSearch label="Coleta" selected={pickup} onSelect={setPickup} near={dropoff} />
  );
  const dropoffField = (
    <PlaceSearch label="Entrega" selected={dropoff} onSelect={setDropoff} near={pickup} />
  );
  const checkout =
    pickup !== null && dropoff !== null ? (
      <Checkout name={name} pickup={pickup} dropoff={dropoff} />
    ) : null;

  if (wideWeb) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <Stack.Title>{TITLE}</Stack.Title>
        <View style={{ flex: 1, flexDirection: "row" }}>
          <ScrollView
            style={{
              width: FORM_MAX_WIDTH,
              flexGrow: 0,
              borderRightWidth: 1,
              borderRightColor: colors.separator,
            }}
            contentContainerStyle={{
              paddingHorizontal: spacing.md,
              paddingVertical: spacing.lg,
              gap: spacing.md,
            }}
          >
            {nameField}
            {pickupField}
            {dropoffField}
            {checkout}
          </ScrollView>
          <View style={{ flex: 1 }}>
            <RoutePreview pickup={pickup} dropoff={dropoff} />
          </View>
        </View>
      </View>
    );
  }

  return (
    <ContentPage title={TITLE}>
      {nameField}
      {pickupField}
      {dropoffField}
      <RoutePreview pickup={pickup} dropoff={dropoff} />
      {checkout}
    </ContentPage>
  );
}

/** Unmounts when a place changes, so a `requestId` is never reused for other addresses. */
function Checkout({ name, pickup, dropoff }: { name: string; pickup: Place; dropoff: Place }) {
  const { api, accountScope } = useAuth();
  const quote = useApiQuery(loadApi.getQuote);
  const submit = useSubmit<Load>();
  const requestId = useRef<string | null>(null);
  const km = distanceMeters(pickup, dropoff) / 1000;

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
        name,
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

  return (
    <>
      {data === null ? null : (
        <>
          <Totem
            placement="standalone"
            title="Rastreio da carga"
            aside="preço único"
            items={[
              { value: formatCents(data.priceCents), label: "por carga" },
              { value: `≈ ${formatKm(km)}`, label: "em linha reta" },
            ]}
          />
          <Card>
            {data.creditAppliedCents > 0 ? (
              <SummaryLine label="Crédito usado" value={formatCents(data.creditAppliedCents)} />
            ) : null}
            <SummaryLine label="Taxa do Pix" value={formatCents(data.pixFeeCents)} />
            <SummaryLine label="Código sem uso em 30 dias" value="vira crédito" />
          </Card>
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
          label={
            data.pixTotalCents === 0
              ? "Pagar com crédito"
              : `Pagar ${formatCents(data.pixTotalCents)} com Pix`
          }
          busyLabel="Criando…"
          busy={submit.busy}
          disabled={submit.coolingDown}
          onPress={() => void send(data)}
        />
      )}
    </>
  );
}
