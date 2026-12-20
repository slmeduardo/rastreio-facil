import { type DriverActiveLoad, RULES, type Wallet } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { fireEvent, screen } from "expo-router/testing-library";
import type { Ref } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { recordServerTime } from "@/api/server-clock";
import * as updates from "@/features/tracking/location-updates";
import { syncTracking } from "@/features/tracking/tracking-control";
import { trackingStore } from "@/features/tracking/tracking-store";
import {
  advance,
  createTestStore,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";
import { clockTime, shortDate } from "./date-format";

const mockTakePictureAsync = jest.fn(async (_options?: unknown) => ({
  base64: "/9j/",
  uri: "file:///cache/photo.jpg",
}));

jest.mock("expo-camera", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View: NativeView } = jest.requireActual<typeof import("react-native")>("react-native");
  const MockCameraView = React.forwardRef(function MockCameraView(
    props: { style?: StyleProp<ViewStyle> },
    ref: Ref<{ takePictureAsync(options: unknown): Promise<unknown> }>,
  ) {
    React.useImperativeHandle(ref, () => ({
      takePictureAsync: (options: unknown) => mockTakePictureAsync(options),
    }));
    return React.createElement(NativeView, { testID: "camera-preview", style: props.style });
  });
  return {
    CameraView: MockCameraView,
    useCameraPermissions: () => [{ granted: true }, jest.fn(async () => ({ granted: true }))],
  };
});

jest.mock("@/features/tracking/location-updates", () => ({
  requestLocationPermission: jest.fn(async () => true),
  requestForegroundLocationPermission: jest.fn(async () => true),
  hasLocationPermission: jest.fn(async () => true),
  startLocationUpdates: jest.fn(async () => {}),
  stopLocationUpdates: jest.fn(async () => {}),
  currentPosition: jest.fn(async () => ({
    lat: -23.9,
    lng: -46.3,
    isMocked: false,
    timestamp: Date.now(),
    isLastKnown: false,
  })),
}));

jest.mock("@/features/tracking/tracking-control", () => ({
  ...jest.requireActual("@/features/tracking/tracking-control"),
  syncTracking: jest.fn(
    async (
      _api: unknown,
      _scope: unknown,
      load: { status: string } | null,
    ): Promise<"on" | "off"> => (load !== null && load.status === "tracking" ? "on" : "off"),
  ),
}));

jest.mock("@/features/tracking/tracking-store", () => ({
  trackingStore: {
    getActive: jest.fn(async () => null),
    setActive: jest.fn(async () => {}),
    setLoadSnapshot: jest.fn(async () => {}),
    getLoadSnapshot: jest.fn(async () => null),
    removeLoadSnapshot: jest.fn(async () => {}),
    add: jest.fn(async () => {}),
    oldest: jest.fn(async () => []),
    remove: jest.fn(async () => {}),
    setReceipt: jest.fn(async () => true),
    getReceipt: jest.fn(async () => null),
    removeReceipt: jest.fn(async () => {}),
    setReceiptRefusal: jest.fn(async () => {}),
    getReceiptRefusal: jest.fn(async () => null),
    removeReceiptRefusal: jest.fn(async () => {}),
    clear: jest.fn(async () => {}),
    count: jest.fn(async () => 0),
  },
}));

type StoreMock = {
  getReceipt: jest.Mock;
  count: jest.Mock;
};

const store = trackingStore as unknown as StoreMock;

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const DROPOFF = { address: "Porto de Santos", lat: -23.9, lng: -46.3 };
const POSITION_AT = new Date(2026, 11, 18, 14, 32, 0).getTime();
const POSITION = {
  lat: DROPOFF.lat + 0.02878,
  lng: DROPOFF.lng,
  isMocked: false,
  timestamp: POSITION_AT,
  isLastKnown: false,
};

const TRACKING_LOAD = {
  id: LOAD_ID,
  status: "tracking" as const,
  name: null,
  pickup: { address: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 },
  dropoff: DROPOFF,
  rewardCents: 700,
  addressChanges: [],
  trackingEndsAt: "2099-12-23T12:00:00.000Z",
};

const NONE: DriverActiveLoad = { load: null };
const TRACKING: DriverActiveLoad = { load: TRACKING_LOAD };

const WALLET: Wallet = {
  availableCents: 700,
  pendingCents: 1200,
  expectedCents: 0,
  emailVerified: true,
  payout: null,
  blockedUntil: null,
  feeCents: 100,
  history: [],
};

const INTERRUPTED: DriverActiveLoad = {
  load: null,
  lastResult: {
    loadId: LOAD_ID,
    outcome: "interrupted",
    rewardCents: 0,
    dropoffAddress: DROPOFF.address,
    endedAt: "2026-12-18T17:32:00.000Z",
  },
};

const RECEIPT = {
  takenAt: "2026-12-18T17:30:00.000Z",
  lat: -23.87,
  lng: -46.3,
  photoBase64: "/9j/",
};

const INTERRUPT_ROUTE = `POST /driver/loads/${LOAD_ID}/interrupt`;
const ok = (body: unknown) => ({ status: 200, body });

beforeEach(() => {
  jest.clearAllMocks();
  store.count.mockResolvedValue(0);
  store.getReceipt.mockResolvedValue(null);
  jest.mocked(updates.currentPosition).mockResolvedValue(POSITION);
});

async function openTracking(
  load: DriverActiveLoad = TRACKING,
  prepare?: (http: ReturnType<typeof createTestStore>["http"]) => void,
) {
  const { store: sessionStore, http } = createTestStore({ session: DRIVER_SESSION });
  prepare?.(http);
  http.script("GET /driver/load", ok(load), ok(NONE), ok(NONE));
  http.script("GET /driver/wallet", ok(WALLET), ok(WALLET));
  await renderWithAuth(sessionStore, { initialUrl: "/" });
  await flush();
  return { sessionStore, http };
}

describe("AC-05.6 — Viagem em tela cheia", () => {
  it("AC-05.6 shows the trip full screen without tabs, with the distance, position time and queued points", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 18, 14, 32, 0));
    store.count.mockResolvedValue(38);

    await openTracking();

    expect(screen.getAllByText("Entrega").length).toBeGreaterThan(0);
    expect(screen.getAllByText(DROPOFF.address).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Rastreio ligado/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/até a entrega/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/guardados/).length).toBeGreaterThan(0);
    expect(
      screen.getByText("Siga viagem. Sem sinal, o app guarda os pontos e envia depois."),
    ).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Interromper a viagem" })).toBeOnTheScreen();

    expect(screen.getAllByText("3,2 km").length).toBeGreaterThan(0);
    expect(screen.getAllByText("posição de 14:32").length).toBeGreaterThan(0);
    expect(screen.getAllByText("38").length).toBeGreaterThan(0);

    expect(screen.queryAllByRole("tab")).toHaveLength(0);
  });

  it("AC-05.6 shows 'Verificando o rastreio…' while the first sync is still checking", async () => {
    jest.mocked(syncTracking).mockImplementationOnce(() => new Promise<"on" | "off">(() => {}));
    await openTracking();

    expect(screen.getAllByText(/Verificando o rastreio…/).length).toBeGreaterThan(0);
    expect(screen.queryAllByText(/Rastreio ligado/)).toHaveLength(0);
  });

  it("AC-05.6 shows the tracking-off section when the phone has no active tracking and opens consent", async () => {
    jest.mocked(syncTracking).mockResolvedValueOnce("off");

    await openTracking();
    await flush();

    expect(updates.currentPosition).not.toHaveBeenCalled();
    expect(screen.getByText("Rastreio desligado neste celular")).toBeOnTheScreen();
    expect(
      screen.getByText("Para continuar esta carga, ligue o rastreio de novo."),
    ).toBeOnTheScreen();
    expect(screen.queryAllByText(/Rastreio ligado/)).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "Ligar rastreio" }));
    await flush();

    expect(screen.getByText("O que o app coleta")).toBeOnTheScreen();
    expect(screen.getByText("Passo 1 de 3")).toBeOnTheScreen();
  });

  it("AC-05.6 Já permiti says the location is still not allowed when permission is still denied", async () => {
    jest.mocked(syncTracking).mockResolvedValueOnce("blocked");
    jest.mocked(syncTracking).mockResolvedValueOnce("blocked");
    await openTracking();
    await flush();

    expect(
      screen.getByText(
        'Para o rastreio, permita a localização "o tempo todo" (ou "sempre") nos ajustes do celular.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Já permiti" })).toBeOnTheScreen();
    jest.mocked(updates.hasLocationPermission).mockResolvedValueOnce(false);

    await fireEvent.press(screen.getByRole("button", { name: "Já permiti" }));
    await flush();

    expect(screen.getByText("A localização ainda não está permitida.")).toBeOnTheScreen();
  });
});

describe("AC-23.3 — Canhoto sem 'o tempo todo'", () => {
  it("AC-23.3 shows the receipt button when tracking is blocked for lack of the background permission", async () => {
    jest.mocked(syncTracking).mockResolvedValueOnce("blocked");
    await openTracking();
    await flush();

    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
  });

  it("AC-23.3 hides the receipt button when tracking is off", async () => {
    jest.mocked(syncTracking).mockResolvedValueOnce("off");
    await openTracking();
    await flush();

    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();
  });

  it("AC-23.3 the receipt photo asks only the while-in-use location permission", async () => {
    jest.mocked(syncTracking).mockResolvedValueOnce("blocked");
    await openTracking();
    await flush();

    await fireEvent.press(screen.getByRole("button", { name: "Fotografar canhoto" }));
    await flush();
    expect(screen.getByText("Enquadre o canhoto inteiro")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Tirar foto e enviar" }));
    await flush();
    await flush();

    expect(updates.requestForegroundLocationPermission).toHaveBeenCalledTimes(1);
    expect(updates.requestLocationPermission).not.toHaveBeenCalled();
  });

  it("AC-23.2 shows the last known position's own time and keeps the receipt button even far from the dropoff", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 11, 18, 14, 32, 0));
    jest.mocked(updates.currentPosition).mockResolvedValueOnce({
      lat: DROPOFF.lat + 0.1,
      lng: DROPOFF.lng,
      isMocked: false,
      timestamp: new Date(2026, 11, 18, 14, 20, 0).getTime(),
      isLastKnown: true,
    });
    await openTracking();
    await flush();
    await flush();

    expect(screen.getAllByText("posição de 14:20").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
  });
});

describe("AC-05.7 — Interromper a viagem", () => {
  it("AC-05.7 Voltar closes the confirmation without calling the API", async () => {
    const { http } = await openTracking();

    await fireEvent.press(screen.getByRole("button", { name: "Interromper a viagem" }));
    await flush();

    expect(screen.getByText("Interromper a viagem?")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Interromper viagem" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen.queryByText("Interromper a viagem?")).toBeNull();
    expect(http.callsTo(INTERRUPT_ROUTE)).toHaveLength(0);
  });

  it("AC-05.7 Interromper viagem posts the interrupt and returns to Início with the tabs", async () => {
    const { http } = await openTracking();
    http.script(INTERRUPT_ROUTE, ok(INTERRUPTED));

    await fireEvent.press(screen.getByRole("button", { name: "Interromper a viagem" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Interromper viagem" }));
    await flush();
    await flush();

    expect(http.callsTo(INTERRUPT_ROUTE)).toHaveLength(1);
    expect(screen.getByText(/Tem um código de carga\?/)).toBeOnTheScreen();
    expect(screen.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Início",
      "Carteira",
      "Conta",
    ]);
  });

  it("AC-05.7 hides Interromper a viagem while a receipt is queued", async () => {
    store.getReceipt.mockResolvedValue(RECEIPT);

    await openTracking();
    await flush();

    expect(screen.queryByRole("button", { name: "Interromper a viagem" })).toBeNull();
  });
});

describe("AC-24.2/AC-24.7 — Viagem", () => {
  it("AC-24.7 a viagem mostra o nome da carga quando existe", async () => {
    const named = {
      ...TRACKING,
      load: { ...TRACKING_LOAD, name: "NF 4821" },
    };
    await openTracking(named);
    await flush();

    expect(screen.getByText("Nome da carga")).toBeOnTheScreen();
    expect(screen.getByText("NF 4821")).toBeOnTheScreen();
  });
});

describe("AC-24.2 — Fim do prazo de rastreio", () => {
  const PHONE_NOW = new Date(2026, 11, 18, 12, 0, 0).getTime();
  const endedNotice = (endsAt: string) => {
    const resultBy = new Date(
      Date.parse(endsAt) + RULES.UNPROVEN_SYNC_HOURS * 3_600_000,
    ).toISOString();
    return `O prazo de 96 h do rastreio acabou. Se você tirou a foto do canhoto antes, ela ainda é enviada. Sem a foto, a carga termina como entrega não comprovada até ${shortDate(resultBy)} às ${clockTime(resultBy)}.`;
  };

  it("AC-24.2 after the deadline by the corrected clock stops collection, hides the receipt, shows the notice and keeps interrupt", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(PHONE_NOW);
    recordServerTime(PHONE_NOW, PHONE_NOW, PHONE_NOW);
    // Phone clock 5 minutes behind the server: the deadline is still in the future on the phone.
    recordServerTime(PHONE_NOW + 5 * 60_000, PHONE_NOW, PHONE_NOW);
    const trackingEndsAt = new Date(PHONE_NOW + 2 * 60_000).toISOString();
    const expiredLoad = {
      ...TRACKING,
      load: { ...TRACKING_LOAD, trackingEndsAt },
    };

    await openTracking(expiredLoad);
    await flush();
    await flush();

    expect(updates.stopLocationUpdates).toHaveBeenCalled();
    expect(updates.currentPosition).not.toHaveBeenCalled();
    expect(screen.getByText(endedNotice(trackingEndsAt))).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();
    expect(screen.getByRole("button", { name: "Interromper a viagem" })).toBeOnTheScreen();
    expect(screen.queryByText("Rastreio desligado neste celular")).toBeNull();

    await act(async () => {
      recordServerTime(PHONE_NOW, PHONE_NOW, PHONE_NOW);
    });
  });

  it("AC-24.2 switches when the deadline passes with the trip open", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(PHONE_NOW);
    recordServerTime(PHONE_NOW, PHONE_NOW, PHONE_NOW);
    const trackingEndsAt = new Date(PHONE_NOW + 10_000).toISOString();
    const openLoad = {
      ...TRACKING,
      load: { ...TRACKING_LOAD, trackingEndsAt },
    };
    jest.mocked(updates.currentPosition).mockResolvedValue({
      ...POSITION,
      lat: DROPOFF.lat,
      lng: DROPOFF.lng,
    });

    await openTracking(openLoad);
    await flush();
    await flush();
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
    expect(screen.queryByText(endedNotice(trackingEndsAt))).toBeNull();

    await advance(9_999);
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
    expect(screen.queryByText(endedNotice(trackingEndsAt))).toBeNull();

    await advance(1);
    await flush();
    await flush();
    expect(screen.getByText(endedNotice(trackingEndsAt))).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();
    expect(screen.getByRole("button", { name: "Interromper a viagem" })).toBeOnTheScreen();
    expect(updates.stopLocationUpdates).toHaveBeenCalled();
  });

  it("AC-24.2 after the deadline with a stored receipt shows its state and the send action", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(PHONE_NOW);
    recordServerTime(PHONE_NOW, PHONE_NOW, PHONE_NOW);
    recordServerTime(PHONE_NOW + 5 * 60_000, PHONE_NOW, PHONE_NOW);
    const trackingEndsAt = new Date(PHONE_NOW + 2 * 60_000).toISOString();
    const expiredLoad = {
      ...TRACKING,
      load: { ...TRACKING_LOAD, trackingEndsAt },
    };
    store.getReceipt.mockResolvedValue(RECEIPT);

    await openTracking(expiredLoad);
    await flush();
    await flush();

    expect(screen.getByText(endedNotice(trackingEndsAt))).toBeOnTheScreen();
    expect(screen.getByText("Canhoto salvo no celular")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Enviar agora" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();
    expect(updates.stopLocationUpdates).not.toHaveBeenCalled();

    await act(async () => {
      recordServerTime(PHONE_NOW, PHONE_NOW, PHONE_NOW);
    });
  });

  it("AC-24.2 clears the expired state when the corrected clock moves back before the deadline", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(PHONE_NOW);
    recordServerTime(PHONE_NOW, PHONE_NOW, PHONE_NOW);
    recordServerTime(PHONE_NOW + 5 * 60_000, PHONE_NOW, PHONE_NOW);
    const trackingEndsAt = new Date(PHONE_NOW + 2 * 60_000).toISOString();
    const expiredLoad = {
      ...TRACKING,
      load: { ...TRACKING_LOAD, trackingEndsAt },
    };
    jest.mocked(updates.currentPosition).mockResolvedValue({
      ...POSITION,
      lat: DROPOFF.lat,
      lng: DROPOFF.lng,
    });

    await openTracking(expiredLoad);
    await flush();
    await flush();
    expect(screen.getByText(endedNotice(trackingEndsAt))).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();

    await act(async () => {
      recordServerTime(PHONE_NOW, PHONE_NOW, PHONE_NOW);
      await jest.advanceTimersByTimeAsync(0);
    });
    await flush();

    expect(screen.queryByText(endedNotice(trackingEndsAt))).toBeNull();
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
  });
});

describe("AC-14.6 — Resultado na hora", () => {
  it("AC-14.6 completed by the shipper shows Carga concluída, the confirmation and the reward", async () => {
    const { store: sessionStore, http } = createTestStore({ session: DRIVER_SESSION });
    const completedByShipper: DriverActiveLoad = {
      load: null,
      lastResult: {
        loadId: LOAD_ID,
        outcome: "completed",
        closedBy: "shipper",
        rewardCents: 700,
        dropoffAddress: DROPOFF.address,
        endedAt: new Date(2026, 11, 18, 17, 32, 0).toISOString(),
        availableAt: new Date(2026, 11, 25, 12, 0, 0).toISOString(),
      },
    };
    http.script("GET /driver/load", ok(completedByShipper));
    http.script("GET /driver/wallet", ok(WALLET));
    await renderWithAuth(sessionStore, { initialUrl: "/" });
    await flush();

    expect(screen.getByRole("header", { name: "Carga concluída" })).toBeOnTheScreen();
    expect(screen.getByText("O embarcador confirmou a entrega.")).toBeOnTheScreen();
    expect(screen.getByText("seu prêmio")).toBeOnTheScreen();
    expect(screen.getAllByText(/R\$\s7,00/).length).toBeGreaterThan(0);
    expect(screen.getByText("libera 25/12")).toBeOnTheScreen();
    expect(jest.mocked(syncTracking)).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      null,
      false,
    );
  });
});
