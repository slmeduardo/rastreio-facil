import {
  type DriverActiveLoad,
  type DriverLoad,
  distanceMeters,
  formatCents,
} from "@rastreio/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import type { ClientError } from "@/api/client";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DriverMap } from "@/components/ui/driver-map";
import { ListRow } from "@/components/ui/list-row";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import type { TrackingState } from "@/features/tracking/tracking-control";
import { OFFLINE_TRIP_TEXT } from "@/features/tracking/tracking-texts";
import { useSubmit } from "@/hooks/use-submit";
import { useHideTabs } from "@/navigation/tab-chrome";
import { colors, spacing, type } from "@/theme";
import { ConsentSteps } from "./consent-steps";
import { formatApproxKm } from "./load-preview";
import { TripScreen } from "./trip-screen";

const START_NOT_CONFIRMED = "Não foi possível confirmar o início do rastreio. Tente de novo.";

export type ActiveLoadProps = {
  load: DriverLoad;
  reload(): void;
  onStarted(load: DriverLoad): void;
  trackingState: TrackingState;
  onTrackingRecheck(): void;
  /** The trip ended (receipt sent, interrupted or wiped): drop any in-memory snapshot. */
  onTripEnded?(): void;
  /** Shown from the device snapshot because the API could not be reached. */
  offline?: boolean;
};

/** A load linked or tracked by the driver: map, addresses, tracking and giving up. */
export function ActiveLoad({
  load,
  reload,
  onStarted,
  trackingState,
  onTrackingRecheck,
  onTripEnded,
  offline = false,
}: ActiveLoadProps) {
  const { api, accountScope, state } = useAuth();
  const email = state.status === "signedIn" ? state.user.email : null;
  const [consenting, setConsenting] = useState(false);
  useHideTabs(load.status === "tracking" || consenting);
  const leaving = useSubmit<DriverActiveLoad>();
  const [confirming, setConfirming] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  async function leave(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await leaving.submit(() => loadApi.withdrawFromLoad(api, scope, load.id));
    if (result?.ok) {
      setConfirming(false);
      reload();
    }
  }

  async function handleStarted(started: DriverLoad | null): Promise<void> {
    setConsenting(false);
    setStartError(null);
    if (started !== null) {
      onStarted(started);
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      reload();
      return;
    }
    // The API always answers with the tracking load; if another client did not, retry the read once.
    let failure: ClientError | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await loadApi.getDriverLoad(api, scope);
      if (result.ok) {
        if (result.data.load !== null) {
          onStarted(result.data.load);
          return;
        }
        continue;
      }
      failure = result.error;
      if (result.error.kind === "api" && result.error.status === 401) {
        break;
      }
    }
    setStartError(failure === null ? START_NOT_CONFIRMED : messageForSignedInAction(failure));
  }

  if (consenting) {
    return (
      <ConsentSteps
        load={load}
        onStarted={(started) => {
          void handleStarted(started);
        }}
        onCancel={() => {
          setConsenting(false);
          setStartError(null);
        }}
      />
    );
  }

  if (load.status === "tracking") {
    return (
      <TripScreen
        load={load}
        trackingState={trackingState}
        onRecheck={onTrackingRecheck}
        reload={reload}
        offline={offline}
        onTripEnded={onTripEnded}
      />
    );
  }

  const distance = distanceMeters(load.pickup, load.dropoff);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title="Carga vinculada"
        subtitle={
          email === null
            ? `${formatCents(load.rewardCents)} se você concluir`
            : `Você entrou como ${email}`
        }
        subtitleWraps
      />
      <View style={{ flex: 1 }}>
        <DriverMap pickup={load.pickup} dropoff={load.dropoff} />
        <Panel
          maxHeight="55%"
          header={
            <Totem
              title="Vá até a coleta"
              items={[
                { value: formatApproxKm(distance), label: "coleta → entrega" },
                { value: formatCents(load.rewardCents), label: "se concluir" },
              ]}
              footnote="Até lá o app não usa o GPS o tempo todo."
            />
          }
        >
          <Card padded={false}>
            {load.name === null ? null : (
              <ListRow title="Nome da carga" detail={load.name} divided />
            )}
            <ListRow title="Coleta" detail={load.pickup.address} />
            <ListRow title="Entrega" detail={load.dropoff.address} selectable divided />
          </Card>
          {offline ? <Notice message={OFFLINE_TRIP_TEXT} /> : null}
          {load.addressChanges.map((change) => (
            <Notice
              key={`${change.field}-${change.at}-${change.to.address}`}
              title={
                change.field === "pickup"
                  ? "O embarcador corrigiu a coleta"
                  : "O embarcador corrigiu a entrega"
              }
              message={`de ${change.from.address} → para ${change.to.address}`}
            />
          ))}
          <FormAlert message={startError} />
          <Button
            label="Iniciar rastreio agora"
            onPress={() => {
              setStartError(null);
              setConsenting(true);
            }}
          />
          <View
            style={{
              gap: spacing.sm,
              paddingTop: spacing.md,
              borderTopWidth: 1,
              borderTopColor: colors.separator,
            }}
          >
            <Button
              label="Desistir da carga"
              variant="outline"
              onPress={() => {
                leaving.clearError();
                setConfirming(true);
              }}
            />
            <Text style={[type.footnote, { color: colors.secondaryLabel, textAlign: "center" }]}>
              A carga volta para o embarcador e você não recebe.
            </Text>
          </View>
        </Panel>
      </View>
      <Dialog
        visible={confirming}
        title="Desistir da carga?"
        message="Você sai desta carga e não recebe nada por ela. O embarcador recebe um código novo para outro motorista."
        confirmLabel="Confirmar desistência"
        busyLabel={leaving.busy ? "Desistindo…" : undefined}
        cancelLabel="Voltar"
        destructive
        busy={leaving.busy}
        confirmDisabled={leaving.coolingDown}
        onConfirm={() => void leave()}
        onCancel={() => {
          setConfirming(false);
          leaving.clearError();
        }}
      >
        <FormAlert
          message={leaving.error === null ? null : messageForSignedInAction(leaving.error)}
        />
      </Dialog>
    </View>
  );
}
