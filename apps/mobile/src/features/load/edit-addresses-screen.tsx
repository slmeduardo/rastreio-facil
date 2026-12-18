import type { EditLoadAddressesRequest, Load, LoadPlace, Place } from "@rastreio/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import type { ApiClient, RequestScope } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { ContentPage } from "@/components/content-page";
import { FormAlert } from "@/components/form-alert";
import { Loading } from "@/components/loading";
import { SubmitButton } from "@/components/submit-button";
import { Dialog } from "@/components/ui/dialog";
import { useAuth } from "@/features/auth/auth-context";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { PlaceSearch } from "./place-search";

const TITLE = "Corrigir endereços";

function toPlace(place: LoadPlace): Place {
  return { label: place.address, lat: place.lat, lng: place.lng };
}

function toLoadPlace(place: Place): LoadPlace {
  return { address: place.label, lat: place.lat, lng: place.lng };
}

function samePlace(a: LoadPlace, b: LoadPlace): boolean {
  return a.address === b.address && a.lat === b.lat && a.lng === b.lng;
}

/** Only the points that changed go in the PATCH; `null` when nothing changed. */
function editedBody(
  load: Load,
  pickup: Place | null,
  dropoff: Place | null,
): EditLoadAddressesRequest | null {
  const body: EditLoadAddressesRequest = {};
  if (pickup !== null) {
    const next = toLoadPlace(pickup);
    if (!samePlace(load.pickup, next)) {
      body.pickup = next;
    }
  }
  if (dropoff !== null) {
    const next = toLoadPlace(dropoff);
    if (!samePlace(load.dropoff, next)) {
      body.dropoff = next;
    }
  }
  return body.pickup === undefined && body.dropoff === undefined ? null : body;
}

/** "Restam {n} correções." with `n` the edits left after this correction. */
export function editsDialogMessage(editsLeft: number | undefined): string {
  const remaining = (editsLeft ?? 0) - 1;
  const tail =
    remaining <= 0
      ? "Esta é a última correção."
      : remaining === 1
        ? "Resta 1 correção."
        : `Restam ${remaining} correções.`;
  return `O motorista vê o que mudou. ${tail}`;
}

/** Corrigir endereços: same place search and map picker as a new load (section 5.4). */
export function EditAddressesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const request = useCallback(
    (client: ApiClient, scope: RequestScope) => loadApi.getLoad(client, scope, id),
    [id],
  );
  const { data: load, error, reload } = useApiQuery(request);
  return (
    <ContentPage title={TITLE}>
      {load === null && error === null ? <Loading /> : null}
      {load === null ? null : <EditAddressesForm key={load.id} load={load} />}
      {load === null && error !== null ? (
        <>
          <FormAlert message={messageForSignedInAction(error)} />
          <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
        </>
      ) : null}
    </ContentPage>
  );
}

function EditAddressesForm({ load }: { load: Load }) {
  const { api, accountScope } = useAuth();
  const router = useRouter();
  const submit = useSubmit<Load>();
  const [pickup, setPickup] = useState<Place | null>(() => toPlace(load.pickup));
  const [dropoff, setDropoff] = useState<Place | null>(() => toPlace(load.dropoff));
  const [confirming, setConfirming] = useState(false);
  const body = editedBody(load, pickup, dropoff);

  async function confirm(): Promise<void> {
    const scope = accountScope();
    if (scope === null || body === null) {
      return;
    }
    const result = await submit.submit(() => loadApi.editLoadAddresses(api, scope, load.id, body));
    if (result === null) {
      return;
    }
    setConfirming(false);
    if (!result.ok) {
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace({ pathname: "/loads/[id]", params: { id: load.id } });
    }
  }

  return (
    <>
      <PlaceSearch
        label="Coleta"
        selected={pickup}
        onSelect={(place) => {
          submit.clearError();
          setPickup(place);
        }}
        near={dropoff ?? toPlace(load.dropoff)}
      />
      <PlaceSearch
        label="Entrega"
        selected={dropoff}
        onSelect={(place) => {
          submit.clearError();
          setDropoff(place);
        }}
        near={pickup ?? toPlace(load.pickup)}
      />
      <FormAlert message={submit.error === null ? null : messageForSignedInAction(submit.error)} />
      <SubmitButton
        label="Salvar correção"
        busyLabel="Corrigindo…"
        busy={submit.busy}
        disabled={body === null || submit.coolingDown}
        onPress={() => {
          if (body === null) {
            return;
          }
          submit.clearError();
          setConfirming(true);
        }}
      />
      <Dialog
        visible={confirming}
        title="Corrigir os endereços?"
        message={editsDialogMessage(load.addressEditsLeft)}
        confirmLabel="Confirmar correção"
        busyLabel="Corrigindo…"
        busy={submit.busy}
        confirmDisabled={submit.coolingDown}
        onConfirm={() => void confirm()}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
