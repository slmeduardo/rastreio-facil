import {
  type DriverActiveLoad,
  type DriverLoad as DriverLoadData,
  type DriverLoadResult,
  formatCents,
  loadCodeSchema,
  RULES,
} from "@rastreio/shared";
import { useState } from "react";
import { Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { ConfirmAction } from "@/components/confirm-action";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { TextField } from "@/components/text-field";
import { useAuth } from "@/features/auth/auth-context";
import { TrackingPanel } from "@/features/tracking/tracking-panel";
import { useApiQuery } from "@/hooks/use-api-query";
import { useSubmit } from "@/hooks/use-submit";
import { colors, spacing, type } from "@/theme";

const BAD_FORMAT = `O código tem ${RULES.CODE_LENGTH} letras e números.`;

/** While tracked: notices the end of the load and sends what is queued. */
const pollWhileTracking = ({ load }: DriverActiveLoad) =>
  load?.status === "tracking" ? 60_000 : null;

/** The driver's home (rule 5.3): the active load, or the field to paste a code. */
export function DriverLoad() {
  const { data, error, reload } = useApiQuery(loadApi.getDriverLoad, pollWhileTracking);
  return (
    <View style={{ gap: spacing.md }}>
      {data?.load ? (
        <ActiveLoad load={data.load} onLeft={reload} />
      ) : (
        <Text style={[type.title, { color: colors.label }]}>
          Conclua a carga e receba {formatCents(RULES.DRIVER_REWARD_CENTS)}
        </Text>
      )}
      {data?.lastResult ? <LastResult result={data.lastResult} /> : null}
      <TrackingPanel answer={data} reload={reload} />
      <FormAlert message={error === null ? null : messageForSignedInAction(error)} />
      {data === null && error !== null ? (
        <SubmitButton label="Tentar de novo" busyLabel="Carregando…" onPress={reload} />
      ) : null}
      {data !== null && data.load === null ? <LinkForm onLinked={reload} /> : null}
    </View>
  );
}

function ActiveLoad({ load, onLeft }: { load: DriverLoadData; onLeft(): void }) {
  const { api, accountScope } = useAuth();
  const leaving = useSubmit<DriverActiveLoad>();

  async function leave(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await leaving.submit(() => loadApi.withdrawFromLoad(api, scope, load.id));
    if (result !== null) {
      onLeft();
    }
  }

  const line = [type.body, { color: colors.label }];
  return (
    <>
      {load.shipperClosedAt === undefined ? null : (
        <Text style={line}>
          O embarcador encerrou a carga: resultado em análise. Deixe o app aberto com internet para
          enviar os dados do celular. Sem envio, o resultado sai em até {RULES.SYNC_DEADLINE_HOURS}{" "}
          horas com o que já chegou.
        </Text>
      )}
      <Text style={[type.title, { color: colors.label }]}>
        {formatCents(load.rewardCents)} se você concluir esta carga
      </Text>
      <Text style={line}>Coleta: {load.pickup.address}</Text>
      <Text style={line}>Entrega: {load.dropoff.address}</Text>
      {load.status !== "linked" ? null : (
        <ConfirmAction
          label="Desistir da carga"
          consequences="Você sai desta carga e não recebe nada por ela."
          confirmLabel="Confirmar desistência"
          busy={leaving.busy}
          disabled={leaving.coolingDown}
          onConfirm={() => void leave()}
        />
      )}
      <FormAlert
        message={leaving.error === null ? null : messageForSignedInAction(leaving.error)}
      />
    </>
  );
}

const RESULT: Record<DriverLoadResult["outcome"], string> = {
  completed: "concluída",
  low_coverage: "encerrada com cobertura de rastreio abaixo do mínimo; sem prêmio",
  unproven_delivery: "encerrada sem comprovação de entrega; sem prêmio",
  interrupted: "viagem interrompida; sem prêmio",
  released: "o embarcador trocou de motorista",
  cancelled: "cancelada pelo embarcador",
};

/** How the last tracked load ended (section 8). */
function LastResult({ result }: { result: DriverLoadResult }) {
  return (
    <Text style={[type.body, { color: colors.label }]}>
      Última carga ({result.dropoffAddress}): {RESULT[result.outcome]}
      {result.rewardCents > 0 ? `. Prêmio: ${formatCents(result.rewardCents)}` : ""}.
    </Text>
  );
}

function LinkForm({ onLinked }: { onLinked(): void }) {
  const { api, accountScope } = useAuth();
  const [code, setCode] = useState("");
  const [fieldError, setFieldError] = useState<string>();
  const submit = useSubmit<DriverActiveLoad>();

  async function send(): Promise<void> {
    const parsed = loadCodeSchema.safeParse(code);
    if (!parsed.success) {
      setFieldError(BAD_FORMAT); // checked on the device: spends no attempt
      return;
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await submit.submit(() => loadApi.linkLoad(api, scope, parsed.data));
    if (result?.ok) {
      onLinked();
    }
  }

  return (
    <>
      <TextField
        label="Código da carga"
        value={code}
        onChangeText={(text) => {
          setCode(text);
          setFieldError(undefined);
        }}
        error={fieldError}
        disabled={submit.busy}
        autoCapitalize="characters"
        autoCorrect={false}
      />
      <FormAlert message={submit.error === null ? null : messageForSignedInAction(submit.error)} />
      <SubmitButton
        label="Vincular carga"
        busyLabel="Vinculando…"
        busy={submit.busy}
        disabled={submit.coolingDown}
        onPress={() => void send()}
      />
    </>
  );
}
