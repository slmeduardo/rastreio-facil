import type { DriverActiveLoad, Wallet } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { Linking } from "react-native";
import { createTestStore, DRIVER_SESSION, flush, renderWithAuth } from "@/test/render-with-auth";

const mockStartTracking = jest.fn();

jest.mock("@/features/tracking/tracking-control", () => ({
  ...jest.requireActual("@/features/tracking/tracking-control"),
  startTracking: (...args: unknown[]) => mockStartTracking(...args),
}));

jest.mock("@/features/tracking/location-updates", () => ({
  requestLocationPermission: jest.fn(async () => true),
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

const updates = jest.requireMock<{
  requestLocationPermission: jest.Mock;
}>("@/features/tracking/location-updates");

const LOAD_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const LINKED: DriverActiveLoad = {
  load: {
    id: LOAD_ID,
    status: "linked",
    name: null,
    pickup: { address: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 },
    dropoff: { address: "Porto de Santos", lat: -23.9, lng: -46.3 },
    rewardCents: 700,
    addressChanges: [],
    trackingEndsAt: null,
  },
};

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

const TRACKING_ROUTE = `POST /driver/loads/${LOAD_ID}/tracking`;
const DENIED_TEXT =
  'Para o rastreio, permita a localização "o tempo todo" (ou "sempre") nos ajustes do celular.';
const ok = (body: unknown) => ({ status: 200, body });

let openSettings: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockStartTracking.mockReset();
  mockStartTracking.mockResolvedValue({ kind: "started" });
  updates.requestLocationPermission.mockClear();
  openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue(undefined);
});

afterEach(() => {
  openSettings.mockRestore();
});

async function openLinked() {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/load", ok(LINKED), ok(LINKED), ok(LINKED));
  http.script("GET /driver/wallet", ok(WALLET), ok(WALLET));
  await renderWithAuth(store, { initialUrl: "/" });
  return { store, http };
}

describe("AC-05.4 — Consentimento em passos", () => {
  it("AC-05.4 Iniciar rastreio agora shows step 1, hides the tabs and Agora não returns without starting", async () => {
    const { http } = await openLinked();

    await fireEvent.press(screen.getByRole("button", { name: "Iniciar rastreio agora" }));
    await flush();

    expect(screen.getByText("Antes do rastreio")).toBeOnTheScreen();
    expect(screen.getByText("Passo 1 de 3")).toBeOnTheScreen();
    expect(screen.getByText("O que o app coleta")).toBeOnTheScreen();
    expect(screen.getByText("Só durante esta carga.")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Agora não" })).toBeOnTheScreen();
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(mockStartTracking).not.toHaveBeenCalled();
    expect(updates.requestLocationPermission).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("button", { name: "Agora não" }));
    await flush();

    expect(screen.getByText("Carga vinculada")).toBeOnTheScreen();
    expect(mockStartTracking).not.toHaveBeenCalled();
    expect(updates.requestLocationPermission).not.toHaveBeenCalled();
    expect(http.callsTo(TRACKING_ROUTE)).toHaveLength(0);
  });

  it("AC-05.4 step 2 asks before permission and Permitir e iniciar calls startTracking and reloads the load", async () => {
    const { http } = await openLinked();

    await fireEvent.press(screen.getByRole("button", { name: "Iniciar rastreio agora" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Continuar" }));
    await flush();

    expect(screen.getByText("Passo 2 de 3")).toBeOnTheScreen();
    expect(screen.getByText(/^Permita a localização "o tempo todo"/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Permitir e iniciar" })).toBeOnTheScreen();
    expect(screen.getAllByRole("button", { name: "Voltar" }).length).toBeGreaterThan(0);
    expect(mockStartTracking).not.toHaveBeenCalled();
    expect(updates.requestLocationPermission).not.toHaveBeenCalled();
    expect(http.callsTo(TRACKING_ROUTE)).toHaveLength(0);

    const before = http.callsTo("GET /driver/load").length;
    await fireEvent.press(screen.getByRole("button", { name: "Permitir e iniciar" }));
    await flush();
    await flush();

    expect(mockStartTracking).toHaveBeenCalledTimes(1);
    expect(mockStartTracking.mock.calls[0]?.[2]).toBe(LOAD_ID);
    expect(http.callsTo(TRACKING_ROUTE)).toHaveLength(0);
    expect(http.callsTo("GET /driver/load").length).toBeGreaterThan(before);
  });
});

describe("AC-05.5 — Permissão negada", () => {
  it("AC-05.5 permission denial explains, opens settings and Já permiti retries startTracking", async () => {
    mockStartTracking.mockResolvedValue({ kind: "permission" });
    const { http } = await openLinked();

    await fireEvent.press(screen.getByRole("button", { name: "Iniciar rastreio agora" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Continuar" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Permitir e iniciar" }));
    await flush();

    expect(mockStartTracking).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Localização não permitida")).toBeOnTheScreen();
    expect(screen.getByText(DENIED_TEXT)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Abrir ajustes" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Já permiti" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Abrir ajustes" }));
    await flush();
    expect(openSettings).toHaveBeenCalledTimes(1);

    mockStartTracking.mockResolvedValue({ kind: "started" });
    await fireEvent.press(screen.getByRole("button", { name: "Já permiti" }));
    await flush();
    await flush();

    expect(mockStartTracking).toHaveBeenCalledTimes(2);
    expect(mockStartTracking.mock.calls[1]?.[2]).toBe(LOAD_ID);
    expect(http.callsTo(TRACKING_ROUTE)).toHaveLength(0);
  });

  it("AC-05.5 Já permiti says the location is still not allowed when permission is still denied", async () => {
    mockStartTracking.mockResolvedValue({ kind: "permission" });
    await openLinked();

    await fireEvent.press(screen.getByRole("button", { name: "Iniciar rastreio agora" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Continuar" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Permitir e iniciar" }));
    await flush();

    await fireEvent.press(screen.getByRole("button", { name: "Já permiti" }));
    await flush();
    await flush();

    expect(screen.getByText("A localização ainda não está permitida.")).toBeOnTheScreen();
    expect(screen.getByText("Localização não permitida")).toBeOnTheScreen();
  });
});
