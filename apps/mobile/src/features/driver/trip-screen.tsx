import type { DriverActiveLoad, DriverLoad } from "@rastreio/shared";
import { useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DriverMap } from "@/components/ui/driver-map";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import { currentPosition } from "@/features/tracking/location-updates";
import { useReceipt } from "@/features/tracking/receipt-flow";
import type { DeviceTracking } from "@/features/tracking/tracking-control";
import { trackingStore } from "@/features/tracking/tracking-store";
import { PERMISSION_DENIED_TEXT } from "@/features/tracking/tracking-texts";
import { useSubmit } from "@/hooks/use-submit";
import { useHideTabs } from "@/navigation/tab-chrome";
import { colors, spacing, type } from "@/theme";
import { ReceiptCamera } from "./receipt-camera";
import { tripNumbers } from "./trip-numbers";

const INTERRUPT_NOTE = "Use se o caminhão quebrou ou a entrega não vai acontecer.";
const INTERRUPT_MESSAGE =
  "A carga termina agora e você não recebe nada por ela. Use se o caminhão quebrou ou a entrega não vai acontecer.";

export type TripScreenProps = {
  load: DriverLoad;
  trackingState: DeviceTracking;
  onRecheck(): void;
  reload(): void;
};

type Position = { lat: number; lng: number; at: string };

/** The tracked trip, full screen: live numbers, map, receipt and interrupting the trip. */
export function TripScreen({ load, trackingState, onRecheck, reload }: TripScreenProps) {
  useHideTabs(true);
  const { api, accountScope } = useAuth();
  const [position, setPosition] = useState<Position | null>(null);
  const [queued, setQueued] = useState(0);
  const [hasReceipt, setHasReceipt] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const interrupting = useSubmit<DriverActiveLoad>();
  const receipt = useReceipt(load, reload);

  useEffect(() => {
    void load.id; // a new load starts a fresh read
    let active = true;
    async function read(): Promise<void> {
      try {
        const current = await currentPosition();
        if (active) {
          setPosition({ lat: current.lat, lng: current.lng, at: new Date().toISOString() });
        }
      } catch {
        // Keep the last position.
      }
      try {
        const total = await trackingStore.count();
        if (active) {
          setQueued(total);
        }
      } catch {
        // Keep the last count.
      }
      try {
        const receipt = await trackingStore.getReceipt();
        if (active) {
          setHasReceipt(receipt !== null);
        }
      } catch {
        // Keep the last receipt state.
      }
    }
    void read();
    const timer = setInterval(() => void read(), 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [load.id]);

  const numbers = tripNumbers({ position, dropoff: load.dropoff, queued });

  async function openInterrupt(): Promise<void> {
    try {
      const receipt = await trackingStore.getReceipt();
      if (receipt !== null) {
        setHasReceipt(true);
        return;
      }
    } catch {
      // Without knowing, follow the last read.
    }
    interrupting.clearError();
    setConfirming(true);
  }

  async function interrupt(): Promise<void> {
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await interrupting.submit(() => loadApi.interruptTrip(api, scope, load.id));
    if (result?.ok) {
      setConfirming(false);
      reload();
    }
  }

  const message =
    interrupting.error === null ? INTERRUPT_MESSAGE : messageForSignedInAction(interrupting.error);

  if (receipt.cameraOpen) {
    return <ReceiptCamera flow={receipt} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title="Entrega"
        subtitle={load.dropoff.address}
        trailing={
          <Text style={[type.listNumber, { color: colors.signal, fontVariant: ["tabular-nums"] }]}>
            {numbers.remaining ?? "—"}
          </Text>
        }
      />
      <View style={{ flex: 1 }}>
        <DriverMap
          pickup={load.pickup}
          dropoff={load.dropoff}
          truck={position === null ? null : { lat: position.lat, lng: position.lng }}
        />
        <Panel
          maxHeight="72%"
          header={
            <Totem
              title="Rastreio ligado"
              aside={numbers.positionAt === null ? undefined : `posição de ${numbers.positionAt}`}
              items={[
                {
                  value: numbers.remaining ?? "—",
                  label: "até a entrega",
                  quiet: numbers.remaining === null,
                },
                { value: numbers.queued, label: "guardados" },
              ]}
              footnote="Siga viagem. Sem sinal, o app guarda os pontos e envia depois."
            />
          }
        >
          {trackingState === "blocked" ? (
            <>
              <Notice message={PERMISSION_DENIED_TEXT} tone="error" />
              <View style={{ gap: spacing.sm }}>
                <Button
                  label="Abrir ajustes"
                  busyLabel="Abrindo…"
                  onPress={() => void Linking.openSettings()}
                />
                <Button label="Já permiti" variant="secondary" onPress={onRecheck} />
              </View>
            </>
          ) : null}
          <ReceiptCamera flow={receipt} />
          {hasReceipt ? null : (
            <View
              style={{
                gap: spacing.sm,
                paddingTop: spacing.md,
                borderTopWidth: 1,
                borderTopColor: colors.separator,
              }}
            >
              <Button
                label="Interromper a viagem"
                variant="outline"
                onPress={() => void openInterrupt()}
              />
              <Text style={[type.footnote, { color: colors.secondaryLabel, textAlign: "center" }]}>
                {INTERRUPT_NOTE}
              </Text>
            </View>
          )}
        </Panel>
      </View>
      <Dialog
        visible={confirming}
        title="Interromper a viagem?"
        message={message}
        confirmLabel="Interromper viagem"
        busyLabel="Interrompendo…"
        cancelLabel="Voltar"
        destructive
        busy={interrupting.busy}
        onConfirm={() => void interrupt()}
        onCancel={() => {
          setConfirming(false);
          interrupting.clearError();
        }}
      />
    </View>
  );
}
