import type { DriverActiveLoad, DriverLoad } from "@rastreio/shared";
import { useEffect, useState } from "react";
import { Linking, Text } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import { FormAlert } from "@/components/form-alert";
import { SubmitButton } from "@/components/submit-button";
import { useAuth } from "@/features/auth/auth-context";
import { colors, type } from "@/theme";
import { ReceiptPanel } from "./receipt-panel";
import { type DeviceTracking, startTracking, syncTracking } from "./tracking-control";

/** Draft, versioned by CURRENT_TRACKING_CONSENT_VERSION (section 6.3). */
const CONSENT = [
  "O que coletamos: sua posição (GPS), a precisão, o horário e se a posição é simulada.",
  "Quando: do momento em que você iniciar até o fim da carga, também com a tela bloqueada ou usando outro app. Sem internet, os pontos ficam no celular e são enviados depois.",
  "Quem vê: o embarcador desta carga, e só enquanto ela está em rastreio.",
  "Por quanto tempo: os pontos são apagados após 90 dias; fica um resumo da rota.",
  "Sair da conta para o rastreio e apaga do celular o que ainda não foi enviado.",
];

const DENIED =
  'Para o rastreio, permita a localização "o tempo todo" (ou "sempre") nos ajustes do celular.';
const DEVICE_FAILED = "Não foi possível ligar o rastreio neste celular. Tente de novo.";

/**
 * Brings the device in line with each answer of `GET /driver/load` and shows the tracking of the
 * active load. `answer` is `null` until the first successful read.
 */
export function TrackingPanel({
  answer,
  reload,
}: {
  answer: DriverActiveLoad | null;
  reload(): void;
}) {
  const { api, accountScope } = useAuth();
  const [device, setDevice] = useState<{ loadId: string; state: DeviceTracking } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    void round; // after a start or the settings, check again
    const scope = accountScope();
    if (answer === null || scope === null) {
      return;
    }
    let current = true;
    void syncTracking(api, scope, answer.load)
      .catch((): DeviceTracking => "off")
      .then((state) => {
        if (current) {
          setDevice({ loadId: answer.load?.id ?? "", state });
        }
      });
    return () => {
      current = false;
    };
  }, [api, accountScope, answer, round]);

  const load = answer?.load;
  // A load the shipper closed has nothing to do here: the effect above syncs it.
  if (!load || load.shipperClosedAt !== undefined) {
    return null;
  }
  const state = device?.loadId === load.id ? device.state : "off";
  const line = [type.body, { color: colors.label }];
  if (load.status === "tracking" && state === "on") {
    return (
      <>
        <Text style={line}>
          Rastreio ligado. Sem internet, os pontos ficam guardados e são enviados depois.
        </Text>
        <ReceiptPanel key={load.id} load={load} onSent={reload} />
      </>
    );
  }
  if (load.status === "tracking" && state === "blocked") {
    return (
      <>
        <Text style={line}>{DENIED}</Text>
        <SettingsButton />
        <SubmitButton
          label="Já permiti"
          busyLabel="Verificando…"
          onPress={() => setRound((n) => n + 1)}
        />
        <ReceiptPanel key={load.id} load={load} onSent={reload} />
      </>
    );
  }
  return (
    // Only a fresh read syncs: the answer on screen still says "linked" and would wipe the start.
    <StartTracking key={load.id} load={load} onStarted={reload} />
  );
}

function SettingsButton() {
  return (
    <SubmitButton
      label="Abrir ajustes"
      busyLabel="Abrindo…"
      onPress={() => void Linking.openSettings()}
    />
  );
}

/** The consent screen and the button of rule 6.1, "Iniciar rastreio agora". */
function StartTracking({ load, onStarted }: { load: DriverLoad; onStarted(): void }) {
  const { api, accountScope } = useAuth();
  const [consenting, setConsenting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; settings?: boolean } | null>(null);
  const line = [type.body, { color: colors.label }];

  async function start(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    setBusy(true);
    setProblem(null);
    const result = await startTracking(api, scope, load.id);
    setBusy(false);
    if (result.kind === "started") {
      onStarted();
    } else if (result.kind === "permission") {
      setProblem({ message: DENIED, settings: true });
    } else if (result.kind === "api") {
      setProblem({ message: messageForSignedInAction(result.error) });
    } else if (result.kind === "device") {
      setProblem({ message: DEVICE_FAILED });
    }
  }

  if (!consenting) {
    return (
      <SubmitButton
        label="Iniciar rastreio agora"
        busyLabel="Iniciando…"
        onPress={() => setConsenting(true)}
      />
    );
  }
  return (
    <>
      <Text style={[type.title, { color: colors.label }]}>Antes de começar</Text>
      {CONSENT.map((text) => (
        <Text key={text} style={line}>
          {text}
        </Text>
      ))}
      <FormAlert message={problem?.message ?? null} />
      {problem?.settings ? <SettingsButton /> : null}
      <SubmitButton
        label="Concordo e iniciar rastreio"
        busyLabel="Iniciando…"
        busy={busy}
        onPress={() => void start()}
      />
      <SubmitButton
        label="Agora não"
        busyLabel="Voltando…"
        disabled={busy}
        onPress={() => setConsenting(false)}
      />
    </>
  );
}
