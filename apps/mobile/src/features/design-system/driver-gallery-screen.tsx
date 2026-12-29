import type { DriverActiveLoad, DriverLoadPreview } from "@rastreio/shared";
import { router, useCanGoBack, useLocalSearchParams } from "expo-router";
import { type ReactNode, useMemo } from "react";
import { ScrollView, Text, View } from "react-native";
import type { ApiClient, ClientError } from "@/api/client";
import { AppBar } from "@/components/ui/app-bar";
import { AuthProvider } from "@/features/auth/auth-context";
import { ActiveLoad } from "@/features/driver/active-load";
import { ConsentSteps, ConsentView } from "@/features/driver/consent-steps";
import { DriverHome, HomeWithoutLoad } from "@/features/driver/driver-home";
import { LoadPreview } from "@/features/driver/load-preview";
import { LoadResult } from "@/features/driver/load-result";
import { ReceiptCamera, type ReceiptCameraProps } from "@/features/driver/receipt-camera";
import { tripNumbers } from "@/features/driver/trip-numbers";
import { INTERRUPT_MESSAGE, TripScreenView } from "@/features/driver/trip-screen";
import { PixKeyForm } from "@/features/wallet/pix-key-form";
import { WalletScreen } from "@/features/wallet/wallet-screen";
import { WithdrawDialog } from "@/features/wallet/withdraw-dialog";
import type { Submit } from "@/hooks/use-submit";
import { colors, radius, spacing, type } from "@/theme";
import {
  createGalleryStore,
  GALLERY_API_EMPTY,
  GALLERY_API_HELD_WALLET,
  GALLERY_API_RESULT_COMPLETED,
  GALLERY_API_RESULT_INTERRUPTED,
  GALLERY_API_WALLET,
  GALLERY_CODE,
  GALLERY_DROPOFF,
  GALLERY_EMPTY,
  GALLERY_LINKED_LOAD,
  GALLERY_PREVIEW,
  GALLERY_RESULTS,
  GALLERY_TRACKING_LOAD,
  GALLERY_TRIP_FAR_POSITION,
  GALLERY_TRIP_NEAR_POSITION,
  GALLERY_USER,
  GALLERY_WALLET,
  galleryReceiptFlow,
} from "./driver-gallery-data";

const FRAME_WIDTH = 390;
const FRAME_HEIGHT = 780;
const INVALID_CODE_ERROR: ClientError = {
  kind: "api",
  status: 404,
  error: { code: "invalid_code" },
  retryAfterSeconds: null,
};

function GalleryAuth({ api, children }: { api: ApiClient; children: ReactNode }) {
  const store = useMemo(() => createGalleryStore(api), [api]);
  return <AuthProvider store={store}>{children}</AuthProvider>;
}

function staticSubmit<T>(error: ClientError | null = null): Submit<T> {
  return {
    submit: async () => null,
    busy: false,
    coolingDown: false,
    cooldownRemaining: 0,
    error,
    clearError: () => {},
  };
}

function HomeEmptyFrame() {
  return (
    <GalleryAuth api={GALLERY_API_EMPTY}>
      <DriverHome />
    </GalleryAuth>
  );
}

function HomeOfflineTrackingFrame() {
  return (
    <GalleryAuth api={GALLERY_API_EMPTY}>
      <HomeWithoutLoad
        email={GALLERY_USER.email}
        data={null}
        error={{ kind: "network" }}
        offlineTracking
        reload={() => {}}
        reloadWallet={() => {}}
        wallet={GALLERY_WALLET}
        code=""
        onChangeCode={() => {}}
        action={staticSubmit<DriverLoadPreview | DriverActiveLoad>()}
        rateLimitNotice={null}
        onRateLimitNotice={() => {}}
        onPreview={() => {}}
      />
    </GalleryAuth>
  );
}

function HomeCodeErrorFrame() {
  return (
    <GalleryAuth api={GALLERY_API_EMPTY}>
      <HomeWithoutLoad
        email={GALLERY_USER.email}
        data={GALLERY_EMPTY}
        error={null}
        reload={() => {}}
        reloadWallet={() => {}}
        wallet={GALLERY_WALLET}
        code={GALLERY_CODE}
        onChangeCode={() => {}}
        action={staticSubmit<DriverLoadPreview | DriverActiveLoad>(INVALID_CODE_ERROR)}
        rateLimitNotice={null}
        onRateLimitNotice={() => {}}
        onPreview={() => {}}
      />
    </GalleryAuth>
  );
}

function HomeResultFrame({ api }: { api: ApiClient }) {
  return (
    <GalleryAuth api={api}>
      <DriverHome />
    </GalleryAuth>
  );
}

function LoadPreviewFrame() {
  return (
    <GalleryAuth api={GALLERY_API_EMPTY}>
      <LoadPreview
        code={GALLERY_CODE}
        preview={GALLERY_PREVIEW}
        action={staticSubmit<DriverLoadPreview | DriverActiveLoad>()}
        rateLimitNotice={null}
        onRateLimitNotice={() => {}}
        onCancel={() => {}}
        onLinked={() => {}}
        onReload={() => {}}
      />
    </GalleryAuth>
  );
}

function ActiveLoadFrame() {
  return (
    <GalleryAuth api={GALLERY_API_EMPTY}>
      <ActiveLoad
        load={GALLERY_LINKED_LOAD}
        reload={() => {}}
        onStarted={() => {}}
        trackingState="off"
        onTrackingRecheck={() => {}}
      />
    </GalleryAuth>
  );
}

function ConsentStepsFrame() {
  return (
    <GalleryAuth api={GALLERY_API_EMPTY}>
      <ConsentSteps load={GALLERY_LINKED_LOAD} onStarted={() => {}} onCancel={() => {}} />
    </GalleryAuth>
  );
}

function ConsentStaticFrame({ step, denied }: { step: 1 | 2 | 3; denied: boolean }) {
  return (
    <ConsentView
      step={step}
      denied={denied}
      busy={false}
      problem={null}
      onBack={() => {}}
      onContinue={() => {}}
      onCancel={() => {}}
      onStart={() => {}}
      onBackToFirst={() => {}}
    />
  );
}

function TripFrame({
  trackingState,
  position,
  queued,
  confirming = false,
  embeddedDialog = false,
}: {
  trackingState: "on" | "off";
  position: { lat: number; lng: number; at: string; isLastKnown: boolean } | null;
  queued: number;
  confirming?: boolean;
  embeddedDialog?: boolean;
}) {
  const receipt = useMemo(() => galleryReceiptFlow(), []);
  const numbers = tripNumbers({ position, dropoff: GALLERY_DROPOFF, queued });
  return (
    <TripScreenView
      load={GALLERY_TRACKING_LOAD}
      trackingState={trackingState}
      numbers={numbers}
      position={position}
      hasReceipt={false}
      confirming={confirming}
      interruptMessage={INTERRUPT_MESSAGE}
      interrupting={{ busy: false, coolingDown: false }}
      receipt={receipt}
      onOpenInterrupt={() => {}}
      onConfirmInterrupt={() => {}}
      onCancelInterrupt={() => {}}
      onStartTracking={() => {}}
      onRecheck={() => {}}
      embeddedDialog={embeddedDialog}
    />
  );
}

function ReceiptStateFrame({
  problem,
  queuedAt = null,
  distanceToDropoff = null,
}: {
  problem: ReceiptCameraProps["flow"]["problem"];
  queuedAt?: string | null;
  distanceToDropoff?: number | null;
}) {
  const flow = useMemo(() => galleryReceiptFlow({ problem, queuedAt }), [problem, queuedAt]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.background, padding: spacing.md }}>
      <ReceiptCamera flow={flow} distanceToDropoff={distanceToDropoff} />
    </View>
  );
}

function LoadResultsFrame() {
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
    >
      {GALLERY_RESULTS.map((result, index) => (
        <LoadResult key={`${result.outcome}-${result.closedBy ?? index}`} result={result} />
      ))}
    </ScrollView>
  );
}

function WalletFrame() {
  return (
    <GalleryAuth api={GALLERY_API_WALLET}>
      <WalletScreen />
    </GalleryAuth>
  );
}

function HeldWalletFrame() {
  return (
    <GalleryAuth api={GALLERY_API_HELD_WALLET}>
      <WalletScreen />
    </GalleryAuth>
  );
}

function WithdrawDialogFrame() {
  return (
    <GalleryAuth api={GALLERY_API_WALLET}>
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <WalletScreen />
        <WithdrawDialog
          visible
          wallet={GALLERY_WALLET}
          onClose={() => {}}
          onDone={() => {}}
          embedded
        />
      </View>
    </GalleryAuth>
  );
}

function PixKeyFormFrame() {
  return (
    <GalleryAuth api={GALLERY_API_WALLET}>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: spacing.md }}
      >
        <PixKeyForm askCpf onSaved={() => {}} />
      </ScrollView>
    </GalleryAuth>
  );
}

type GalleryEntry = {
  id: string;
  caption: string;
  render(): ReactNode;
};

const ENTRIES: readonly GalleryEntry[] = [
  {
    id: "home-empty",
    caption: "Início sem carga: código vazio e carteira com R$ 7,00 disponível",
    render: () => <HomeEmptyFrame />,
  },
  {
    id: "home-offline-tracking",
    caption: "Início sem internet com rastreio ativo neste celular: a carga continua",
    render: () => <HomeOfflineTrackingFrame />,
  },
  {
    id: "home-code-error",
    caption: "Início com código não encontrado ou já usado",
    render: () => <HomeCodeErrorFrame />,
  },
  {
    id: "home-result-completed",
    caption: "Início com resultado de carga concluída (canhoto) e liberação",
    render: () => <HomeResultFrame api={GALLERY_API_RESULT_COMPLETED} />,
  },
  {
    id: "home-result-interrupted",
    caption: "Início com resultado de viagem interrompida",
    render: () => <HomeResultFrame api={GALLERY_API_RESULT_INTERRUPTED} />,
  },
  {
    id: "load-preview",
    caption: "Prévia da carga: coleta, entrega, distância e prêmio de R$ 7,00",
    render: () => <LoadPreviewFrame />,
  },
  {
    id: "active-load",
    caption: "Carga vinculada com o botão Iniciar rastreio agora",
    render: () => <ActiveLoadFrame />,
  },
  {
    id: "consent-1",
    caption: "Consentimento, passo 1: o que o app coleta",
    render: () => <ConsentStepsFrame />,
  },
  {
    id: "consent-2",
    caption: "Consentimento, passo 2: localização o tempo todo",
    render: () => <ConsentStaticFrame step={2} denied={false} />,
  },
  {
    id: "consent-denied",
    caption: "Consentimento com a localização não permitida",
    render: () => <ConsentStaticFrame step={3} denied />,
  },
  {
    id: "trip-on",
    caption: "Viagem com rastreio ligado, longe do destino, com totem e números",
    render: () => <TripFrame trackingState="on" position={GALLERY_TRIP_FAR_POSITION} queued={3} />,
  },
  {
    id: "trip-near",
    caption: "Viagem perto do destino com o canhoto disponível",
    render: () => <TripFrame trackingState="on" position={GALLERY_TRIP_NEAR_POSITION} queued={0} />,
  },
  {
    id: "trip-far-receipt",
    caption: "Viagem longe do destino: o canhoto fica travado até 2 km",
    render: () => <TripFrame trackingState="on" position={GALLERY_TRIP_FAR_POSITION} queued={0} />,
  },
  {
    id: "trip-off",
    caption: "Viagem com o rastreio desligado neste celular",
    render: () => <TripFrame trackingState="off" position={null} queued={0} />,
  },
  {
    id: "trip-interrupt-dialog",
    caption: "Diálogo de interromper a viagem aberto",
    render: () => (
      <TripFrame
        trackingState="on"
        position={GALLERY_TRIP_FAR_POSITION}
        queued={3}
        confirming
        embeddedDialog
      />
    ),
  },
  {
    id: "receipt-too-far",
    caption: "Canhoto: motorista longe do destino",
    render: () => <ReceiptStateFrame problem="too_far" />,
  },
  {
    id: "receipt-no-permission",
    caption: "Canhoto: sem acesso à câmera",
    render: () => <ReceiptStateFrame problem="no_permission" />,
  },
  {
    id: "receipt-refused",
    caption: "Canhoto: foto não aceita",
    render: () => <ReceiptStateFrame problem="refused" />,
  },
  {
    id: "receipt-queued",
    caption: "Canhoto salvo no celular, aguardando internet",
    render: () => <ReceiptStateFrame problem={null} queuedAt="2026-12-18T17:30:00.000Z" />,
  },
  {
    id: "load-results",
    caption: "Todos os resultados de carga em uma lista",
    render: () => <LoadResultsFrame />,
  },
  {
    id: "wallet",
    caption: "Carteira com R$ 7,00 disponível, R$ 7,00 em espera e movimentos",
    render: () => <WalletFrame />,
  },
  {
    id: "wallet-held",
    caption: "Carteira com prêmio em análise e a data de liberação automática",
    render: () => <HeldWalletFrame />,
  },
  {
    id: "withdraw-dialog",
    caption: "Diálogo de saque aberto: saque, sem taxa e valor a receber",
    render: () => <WithdrawDialogFrame />,
  },
  {
    id: "pix-key-form",
    caption: "Formulário de cadastro de CPF e chave Pix",
    render: () => <PixKeyFormFrame />,
  },
];

/** Dev-only gallery of the driver screens with synthetic data; `?only=<id>` shows one full-window. */
export function DriverGalleryScreen() {
  const params = useLocalSearchParams<{ only?: string | string[] }>();
  const rawOnly = params.only;
  const only = Array.isArray(rawOnly) ? rawOnly[0] : rawOnly;
  const found = only === undefined ? undefined : ENTRIES.find((entry) => entry.id === only);
  const canGoBack = useCanGoBack();

  if (found !== undefined) {
    return <View style={{ flex: 1, backgroundColor: colors.background }}>{found.render()}</View>;
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <AppBar
        title="Galeria do motorista"
        subtitle="TELAS DO MOTORISTA · SÓ EM DEV"
        onBack={canGoBack ? () => router.back() : undefined}
      />
      <ScrollView contentContainerStyle={{ padding: spacing.md, gap: spacing.xl }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xl }}>
          {ENTRIES.map((entry) => (
            <View key={entry.id} style={{ gap: spacing.sm, width: FRAME_WIDTH }}>
              <View
                style={{
                  width: FRAME_WIDTH,
                  height: FRAME_HEIGHT,
                  borderWidth: 1,
                  borderColor: colors.separator,
                  borderRadius: radius.lg,
                  overflow: "hidden",
                  backgroundColor: colors.background,
                }}
              >
                <View style={{ flex: 1 }}>{entry.render()}</View>
              </View>
              <View style={{ gap: spacing.xxs }}>
                <Text style={[type.callout, { color: colors.label, fontWeight: "700" }]}>
                  {entry.caption}
                </Text>
                <Text style={[type.caption, { color: colors.secondaryLabel }]}>{entry.id}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
