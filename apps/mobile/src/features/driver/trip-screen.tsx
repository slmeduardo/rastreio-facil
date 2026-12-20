import { type DriverActiveLoad, type DriverLoad, distanceMeters, RULES } from "@rastreio/shared";
import { useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { messageForSignedInAction } from "@/api/error-messages";
import * as loadApi from "@/api/load-api";
import { correctedNow, subscribeServerClock } from "@/api/server-clock";
import { AppBar } from "@/components/ui/app-bar";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { DriverMap } from "@/components/ui/driver-map";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { Totem } from "@/components/ui/totem";
import { useAuth } from "@/features/auth/auth-context";
import {
  currentPosition,
  hasLocationPermission,
  stopLocationUpdates,
} from "@/features/tracking/location-updates";
import type { ReceiptFlow } from "@/features/tracking/receipt-flow";
import { useReceipt } from "@/features/tracking/receipt-flow";
import {
  type TrackingState,
  trackingWindowEnded,
  trackingWindowEndsAt,
} from "@/features/tracking/tracking-control";
import { TrackingClockNotice } from "@/features/tracking/tracking-panel";
import { trackingStore } from "@/features/tracking/tracking-store";
import { OFFLINE_TRIP_TEXT, PERMISSION_DENIED_TEXT } from "@/features/tracking/tracking-texts";
import { endTracking, hasPendingUpload, uploadPending } from "@/features/tracking/upload-queue";
import { useSubmit } from "@/hooks/use-submit";
import { useHideTabs } from "@/navigation/tab-chrome";
import { colors, spacing, type } from "@/theme";
import { ConsentSteps } from "./consent-steps";
import { clockTime, shortDate } from "./date-format";
import { ReceiptCamera } from "./receipt-camera";
import { type TripNumbers, tripNumbers } from "./trip-numbers";

const INTERRUPT_NOTE = "Use se o caminhão quebrou ou a entrega não vai acontecer.";
export const INTERRUPT_MESSAGE =
  "A carga termina agora e você não recebe nada por ela. Use se o caminhão quebrou ou a entrega não vai acontecer.";

/** Notice shown once the 96 h tracking window is over (section 6.4, part 24). */
export function trackingEndedMessage(trackingEndsAt: string): string {
  const resultBy = new Date(
    Date.parse(trackingEndsAt) + RULES.UNPROVEN_SYNC_HOURS * 3_600_000,
  ).toISOString();
  return `O prazo de 96 h do rastreio acabou. Se você tirou a foto do canhoto antes, ela ainda é enviada. Sem a foto, a carga termina como entrega não comprovada até ${shortDate(resultBy)} às ${clockTime(resultBy)}.`;
}

/** Becomes true when the corrected clock reaches `trackingEndsAt`, with one timer. */
function useTrackingExpired(load: DriverLoad): boolean {
  const endsAt = trackingWindowEndsAt(load);
  const [passedAt, setPassedAt] = useState<number | null>(() =>
    endsAt !== null && trackingWindowEnded(load) ? endsAt : null,
  );
  const expired = endsAt !== null && passedAt === endsAt;

  useEffect(() => {
    if (endsAt === null) {
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let reset: ReturnType<typeof setTimeout> | undefined;
    const clear = () => {
      if (timer !== undefined) clearTimeout(timer);
      if (reset !== undefined) clearTimeout(reset);
      timer = undefined;
      reset = undefined;
    };
    const schedule = () => {
      clear();
      const remaining = endsAt - correctedNow();
      if (remaining <= 0) {
        // Deferred so the state change is never synchronous inside the effect body.
        timer = setTimeout(() => setPassedAt(endsAt), 0);
        return;
      }
      // The corrected clock moved back before the deadline: clear a stale expired state.
      reset = setTimeout(() => setPassedAt(null), 0);
      const check = () => {
        const left = endsAt - correctedNow();
        if (left <= 0) {
          timer = undefined;
          setPassedAt(endsAt);
          return;
        }
        timer = setTimeout(check, left);
      };
      timer = setTimeout(check, remaining);
    };
    schedule();
    const unsubscribe = subscribeServerClock(schedule);
    return () => {
      unsubscribe();
      clear();
    };
  }, [endsAt]);

  return expired;
}

export type TripScreenProps = {
  load: DriverLoad;
  trackingState: TrackingState;
  onRecheck(): void;
  reload(): void;
  /** Shown from the device snapshot because the API could not be reached. */
  offline?: boolean;
  /** The trip ended (receipt sent, interrupted or wiped): drop any in-memory snapshot. */
  onTripEnded?(): void;
};

type Position = { lat: number; lng: number; at: string; isLastKnown: boolean };

export type TripScreenViewProps = {
  load: DriverLoad;
  trackingState: TrackingState;
  numbers: TripNumbers;
  position: Position | null;
  hasReceipt: boolean;
  confirming: boolean;
  interruptMessage: string;
  interrupting: { busy: boolean; coolingDown: boolean };
  receipt: ReceiptFlow;
  onOpenInterrupt(): void;
  onConfirmInterrupt(): void;
  onCancelInterrupt(): void;
  onStartTracking(): void;
  onRecheck(): void;
  /** "Já permiti" was pressed and the location permission is still denied. */
  recheckMessage?: string | null;
  /** The device snapshot is on screen because the API could not be reached. */
  offline?: boolean;
  /** The tracking window ended: no collection, no receipt, notice with the deadline. */
  expired?: boolean;
  /** Dev gallery frames only: draws the interrupt dialog inside the parent instead of a modal. */
  embeddedDialog?: boolean;
};

/** The tracked trip content, without the device/API hooks (shared with the dev gallery). */
export function TripScreenView({
  load,
  trackingState,
  numbers,
  position,
  hasReceipt,
  confirming,
  interruptMessage,
  interrupting,
  receipt,
  onOpenInterrupt,
  onConfirmInterrupt,
  onCancelInterrupt,
  onStartTracking,
  onRecheck,
  recheckMessage = null,
  offline = false,
  expired = false,
  embeddedDialog = false,
}: TripScreenViewProps) {
  const ended = expired || trackingState === "expired";
  const showTotem = !ended && (trackingState === "checking" || trackingState === "on");
  const canSendReceipt = !ended && (trackingState === "on" || trackingState === "blocked");
  const showStoredReceipt = ended && receipt.queuedAt !== null;
  const distanceToDropoff =
    position === null || position.isLastKnown ? null : distanceMeters(position, load.dropoff);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title="Entrega"
        subtitle={load.dropoff.address}
        subtitleWraps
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
          maxHeight="55%"
          header={
            showTotem ? (
              <Totem
                title={trackingState === "checking" ? "Verificando o rastreio…" : "Rastreio ligado"}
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
            ) : undefined
          }
        >
          {load.name === null ? null : (
            <View style={{ gap: spacing.xxs }}>
              <Text style={[type.footnote, { color: colors.secondaryLabel }]}>Nome da carga</Text>
              <Text accessibilityRole="header" style={[type.headline, { color: colors.label }]}>
                {load.name}
              </Text>
            </View>
          )}
          {offline ? <Notice message={OFFLINE_TRIP_TEXT} /> : null}
          {ended && load.trackingEndsAt !== null ? (
            <Notice message={trackingEndedMessage(load.trackingEndsAt)} />
          ) : null}
          {showTotem ? <TrackingClockNotice /> : null}
          {trackingState === "off" && !ended ? (
            <View style={{ gap: spacing.sm }}>
              <Text accessibilityRole="header" style={[type.title, { color: colors.label }]}>
                Rastreio desligado neste celular
              </Text>
              <Text style={[type.body, { color: colors.label }]}>
                Para continuar esta carga, ligue o rastreio de novo.
              </Text>
              <Button label="Ligar rastreio" onPress={onStartTracking} />
            </View>
          ) : null}
          {trackingState === "blocked" && !ended ? (
            <>
              <Notice message={PERMISSION_DENIED_TEXT} tone="error" />
              {recheckMessage === null ? null : <Notice message={recheckMessage} tone="error" />}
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
          {canSendReceipt || showStoredReceipt ? (
            <ReceiptCamera flow={receipt} distanceToDropoff={distanceToDropoff} />
          ) : null}
          {hasReceipt || receipt.queuedAt !== null || receipt.busy ? null : (
            <View
              style={{
                gap: spacing.sm,
                paddingTop: spacing.md,
                borderTopWidth: 1,
                borderTopColor: colors.separator,
              }}
            >
              <Button label="Interromper a viagem" variant="outline" onPress={onOpenInterrupt} />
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
        message={interruptMessage}
        confirmLabel="Interromper viagem"
        busyLabel="Interrompendo…"
        cancelLabel="Voltar"
        destructive
        busy={interrupting.busy}
        confirmDisabled={interrupting.coolingDown}
        onConfirm={onConfirmInterrupt}
        onCancel={onCancelInterrupt}
        embedded={embeddedDialog}
      />
    </View>
  );
}

/** The tracked trip, full screen: live numbers, map, receipt and interrupting the trip. */
export function TripScreen({
  load,
  trackingState,
  onRecheck,
  reload,
  offline = false,
  onTripEnded,
}: TripScreenProps) {
  useHideTabs(true);
  const { api, accountScope } = useAuth();
  const [position, setPosition] = useState<Position | null>(null);
  const [queued, setQueued] = useState(0);
  const [hasReceipt, setHasReceipt] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [consenting, setConsenting] = useState(false);
  const interrupting = useSubmit<DriverActiveLoad>();
  const [recheckMessage, setRecheckMessage] = useState<string | null>(null);
  const expired = useTrackingExpired(load);
  const receipt = useReceipt(load, () => {
    onTripEnded?.();
    reload();
  });
  const refreshReceipt = receipt.refreshStored;

  useEffect(() => {
    if (!expired) {
      return;
    }
    const scope = accountScope();
    void (async () => {
      if (scope !== null && (await hasPendingUpload())) {
        await uploadPending(api, scope).catch(() => {});
      }
      if (scope === null || !(await hasPendingUpload())) {
        await stopLocationUpdates().catch(() => {});
      }
    })().catch(() => {});
  }, [expired, api, accountScope]);

  useEffect(() => {
    void load.id; // a new load starts a fresh read
    let active = true;
    async function read(): Promise<void> {
      try {
        const stored = await trackingStore.getReceipt();
        if (active) {
          setHasReceipt(stored !== null);
        }
      } catch {
        // Keep the last receipt state.
      }
      void refreshReceipt();
      try {
        const total = await trackingStore.count();
        if (active) {
          setQueued(total);
        }
      } catch {
        // Keep the last count.
      }
      if (trackingState !== "on" || expired) {
        return;
      }
      try {
        const current = await currentPosition();
        if (active) {
          setPosition({
            lat: current.lat,
            lng: current.lng,
            at: new Date(current.timestamp).toISOString(),
            isLastKnown: current.isLastKnown,
          });
        }
      } catch {
        // Keep the last position.
      }
    }
    void read();
    const timer = setInterval(() => void read(), 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [load.id, trackingState, expired, refreshReceipt]);

  const numbers = tripNumbers({ position, dropoff: load.dropoff, queued });

  async function openInterrupt(): Promise<void> {
    try {
      const stored = await trackingStore.getReceipt();
      if (stored !== null) {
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
    try {
      const stored = await trackingStore.getReceipt();
      if (stored !== null) {
        setHasReceipt(true);
        setConfirming(false);
        interrupting.clearError();
        return;
      }
    } catch {
      // Without knowing, follow the last read.
    }
    const scope = accountScope();
    if (scope === null) {
      return;
    }
    const result = await interrupting.submit(() => loadApi.interruptTrip(api, scope, load.id));
    if (result?.ok) {
      setConfirming(false);
      try {
        await endTracking();
      } catch {
        // The queue is still cleared by the next sync; reload regardless.
      }
      onTripEnded?.();
      reload();
      return;
    }
    if (
      result !== null &&
      !result.ok &&
      result.error.kind === "api" &&
      (result.error.status === 404 || result.error.status === 409)
    ) {
      reload();
    }
  }

  const message =
    interrupting.error === null ? INTERRUPT_MESSAGE : messageForSignedInAction(interrupting.error);

  async function recheckPermission(): Promise<void> {
    setRecheckMessage(null);
    onRecheck();
    try {
      if (!(await hasLocationPermission())) {
        setRecheckMessage("A localização ainda não está permitida.");
      }
    } catch {
      setRecheckMessage("A localização ainda não está permitida.");
    }
  }

  const distanceToDropoff =
    position === null || position.isLastKnown ? null : distanceMeters(position, load.dropoff);
  if (receipt.cameraOpen && trackingState !== "checking" && !expired) {
    return <ReceiptCamera flow={receipt} distanceToDropoff={distanceToDropoff} />;
  }
  if (consenting) {
    return (
      <ConsentSteps
        load={load}
        onStarted={() => {
          setConsenting(false);
          onRecheck();
        }}
        onCancel={() => setConsenting(false)}
      />
    );
  }

  return (
    <TripScreenView
      load={load}
      trackingState={trackingState}
      numbers={numbers}
      position={position}
      hasReceipt={hasReceipt}
      confirming={confirming}
      interruptMessage={message}
      interrupting={{ busy: interrupting.busy, coolingDown: interrupting.coolingDown }}
      receipt={receipt}
      onOpenInterrupt={() => void openInterrupt()}
      onConfirmInterrupt={() => void interrupt()}
      onCancelInterrupt={() => {
        setConfirming(false);
        interrupting.clearError();
      }}
      onStartTracking={() => setConsenting(true)}
      onRecheck={() => void recheckPermission()}
      recheckMessage={recheckMessage}
      offline={offline}
      expired={expired}
    />
  );
}
