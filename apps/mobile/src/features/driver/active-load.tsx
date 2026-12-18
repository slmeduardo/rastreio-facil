import {
  type DriverActiveLoad,
  type DriverLoad,
  distanceMeters,
  formatCents,
  RULES,
} from "@rastreio/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { Card } from "@/components/card";
import { FormAlert } from "@/components/form-alert";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DriverMap } from "@/components/ui/driver-map";
import { ListRow } from "@/components/ui/list-row";
import { Panel } from "@/components/ui/panel";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import { TrackingPanel } from "@/features/tracking/tracking-panel";
import { useSubmit } from "@/hooks/use-submit";
import { useHideTabs } from "@/navigation/tab-chrome";
import { colors, spacing, type } from "@/theme";
import { formatApproxKm } from "./load-preview";

export type ActiveLoadProps = {
  answer: DriverActiveLoad;
  load: DriverLoad;
  reload(): void;
};

/** A load linked or tracked by the driver: map, addresses, tracking and giving up. */
export function ActiveLoad({ answer, load, reload }: ActiveLoadProps) {
  const { api, accountScope } = useAuth();
  useHideTabs(load.status === "tracking");
  const leaving = useSubmit<DriverActiveLoad>();
  const [confirming, setConfirming] = useState(false);

  async function leave(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await leaving.submit(() => loadApi.withdrawFromLoad(api, scope, load.id));
    if (result !== null) {
      setConfirming(false);
      reload();
    }
  }

  const shipperClosed =
    load.shipperClosedAt === undefined ? null : (
      <Text style={[type.body, { color: colors.label }]}>
        O embarcador encerrou a carga: resultado em análise. Deixe o app aberto com internet para
        enviar os dados do celular. Sem envio, o resultado sai em até {RULES.SYNC_DEADLINE_HOURS}{" "}
        horas com o que já chegou.
      </Text>
    );

  if (load.status === "tracking") {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <AppBar
          title="Carga em rastreio"
          subtitle={`${formatCents(load.rewardCents)} se você concluir`}
        />
        <View style={{ flex: 1 }}>
          <DriverMap pickup={load.pickup} dropoff={load.dropoff} />
          <Panel maxHeight="70%">
            {shipperClosed}
            <Card padded={false}>
              <ListRow title="Coleta" detail={load.pickup.address} />
              <ListRow title="Entrega" detail={load.dropoff.address} divided />
            </Card>
            <TrackingPanel answer={answer} reload={reload} />
          </Panel>
        </View>
      </View>
    );
  }

  const distance = distanceMeters(load.pickup, load.dropoff);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title="Carga vinculada"
        subtitle={`${formatCents(load.rewardCents)} se você concluir`}
      />
      <View style={{ flex: 1 }}>
        <DriverMap pickup={load.pickup} dropoff={load.dropoff} />
        <Panel
          maxHeight="72%"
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
          {shipperClosed}
          <Card padded={false}>
            <ListRow title="Coleta" detail={load.pickup.address} />
            <ListRow title="Entrega" detail={load.dropoff.address} divided />
          </Card>
          <TrackingPanel answer={answer} reload={reload} />
          <FormAlert
            message={leaving.error === null ? null : messageForSignedInAction(leaving.error)}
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
              onPress={() => setConfirming(true)}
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
        busyLabel="Desistindo…"
        cancelLabel="Voltar"
        destructive
        busy={leaving.busy}
        onConfirm={() => void leave()}
        onCancel={() => setConfirming(false)}
      />
    </View>
  );
}
