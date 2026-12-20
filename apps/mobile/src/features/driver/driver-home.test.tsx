import type { DriverActiveLoad, DriverLoad, Wallet } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import {
  advance,
  createTestStore,
  DRIVER_SESSION,
  flush,
  type Reply,
  renderWithAuth,
} from "@/test/render-with-auth";

const mockGetActive = jest.fn(async (): Promise<{ loadId: string; userId: string } | null> => null);
const mockGetLoadSnapshot = jest.fn(async (_userId: string): Promise<DriverLoad | null> => null);
const mockSetLoadSnapshot = jest.fn(async (_userId: string, _load: DriverLoad) => {});
const mockRemoveLoadSnapshot = jest.fn(async () => {});

jest.mock("@/features/tracking/tracking-store", () => ({
  trackingStore: {
    getActive: () => mockGetActive(),
    setActive: jest.fn(async () => {}),
    setLoadSnapshot: (userId: string, load: DriverLoad) => mockSetLoadSnapshot(userId, load),
    getLoadSnapshot: (userId: string) => mockGetLoadSnapshot(userId),
    removeLoadSnapshot: () => mockRemoveLoadSnapshot(),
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

const NONE: DriverActiveLoad = { load: null };
const LINKED: DriverActiveLoad = {
  load: {
    id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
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

const LAST_COMPLETED: DriverActiveLoad = {
  load: null,
  lastResult: {
    loadId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f2a3b4c5d",
    outcome: "completed",
    rewardCents: 700,
    dropoffAddress: "Porto de Santos",
    endedAt: "2026-12-18T10:00:00.000Z",
    availableAt: "2026-12-25T10:00:00.000Z",
    closedBy: "receipt",
  },
};

const LAST_INTERRUPTED: DriverActiveLoad = {
  load: null,
  lastResult: {
    loadId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f2a3b4c5d",
    outcome: "interrupted",
    rewardCents: 0,
    dropoffAddress: "Porto de Santos",
    endedAt: "2026-12-18T10:00:00.000Z",
  },
};

const ok = (body: unknown): Reply => ({ status: 200, body });

beforeEach(() => {
  jest.clearAllMocks();
  mockGetActive.mockResolvedValue(null);
  mockGetLoadSnapshot.mockResolvedValue(null);
  mockSetLoadSnapshot.mockResolvedValue(undefined);
  mockRemoveLoadSnapshot.mockResolvedValue(undefined);
});

async function openHome(load: DriverActiveLoad = NONE) {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/load", ok(load));
  http.script("GET /driver/wallet", ok(WALLET));
  await renderWithAuth(store, { initialUrl: "/" });
  return { store, http };
}

async function openPreviewWith(reply: Reply) {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/load", ok(NONE));
  http.script("GET /driver/wallet", ok(WALLET));
  http.script("POST /driver/load/preview", reply);
  await renderWithAuth(store, { initialUrl: "/" });

  await fireEvent.changeText(screen.getByLabelText("Código da carga"), "abcd-efgh-2345");
  await fireEvent.press(screen.getByRole("button", { name: "Ver carga" }));
  await flush();
  return { store, http };
}

describe("AC-05.1 — Início sem carga", () => {
  it("AC-05.1 shows the code field, the wallet summary, the last result and the tabs", async () => {
    const { http } = await openHome(LAST_COMPLETED);

    expect(screen.getByRole("header", { name: "Início" })).toBeOnTheScreen();
    expect(screen.getByText(/Tem um código de carga\?/)).toBeOnTheScreen();
    expect(screen.getByLabelText("Código da carga")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Ver carga" })).toBeOnTheScreen();

    expect(screen.getAllByText("Carteira").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/R\$\s7,00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/disponível/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/R\$\s12,00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/em espera/).length).toBeGreaterThan(0);

    expect(
      screen.getByText("Maiúsculas ou minúsculas, tanto faz. Uma carga ativa por vez."),
    ).toBeOnTheScreen();
    expect(screen.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Início",
      "Carteira",
      "Conta",
    ]);
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Carga concluída" })).toBeOnTheScreen();
    expect(screen.getAllByText(/R\$\s7,00/).length).toBeGreaterThan(0);
    expect(screen.getByText("seu prêmio")).toBeOnTheScreen();

    expect(http.callsTo("GET /driver/load").length).toBeGreaterThanOrEqual(1);
    expect(http.callsTo("GET /driver/wallet").length).toBeGreaterThanOrEqual(1);
  });

  it("AC-05.1 offline cold start with active tracking shows the continuity state and no code field", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", "network");
    http.script("GET /driver/wallet", ok(WALLET));
    mockGetActive.mockResolvedValue({
      loadId: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
      userId: DRIVER_SESSION.user.id,
    });
    await renderWithAuth(store, { initialUrl: "/" });
    await flush();

    expect(screen.getByRole("header", { name: "Sua carga continua" })).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Sem internet agora. O rastreio segue neste celular e envia os pontos depois.",
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText("Código da carga")).toBeNull();
    expect(screen.queryByRole("button", { name: "Ver carga" })).toBeNull();
    const retry = screen.getByRole("button", { name: "Tentar de novo" });
    expect(retry).toBeOnTheScreen();

    await fireEvent.press(retry);
    await flush();
    expect(http.callsTo("GET /driver/load").length).toBeGreaterThanOrEqual(2);
  });

  it("AC-05.1 offline cold start with active tracking of another account still shows the code field", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", "network");
    http.script("GET /driver/wallet", ok(WALLET));
    mockGetActive.mockResolvedValue({
      loadId: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
      userId: "0b7d4c2e-1a3f-4e5d-8c9b-2a1b3c4d5e6f",
    });
    await renderWithAuth(store, { initialUrl: "/" });
    await flush();

    expect(screen.getByLabelText("Código da carga")).toBeOnTheScreen();
    expect(screen.queryByText("Sua carga continua")).toBeNull();
  });

  it("AC-05.1 shows an interrupted last result without a reward", async () => {
    await openHome(LAST_INTERRUPTED);

    expect(screen.getByRole("header", { name: "Viagem interrompida" })).toBeOnTheScreen();
    expect(screen.getByText("Você já pode pegar outra carga.")).toBeOnTheScreen();
  });
});

describe("AC-23.1 — Viagem sem internet", () => {
  const OFFLINE_TEXT = "Sem internet. O que você fizer fica salvo e é enviado quando houver sinal.";
  const TRACKED = LINKED.load as DriverLoad;
  const TRACKING_LOAD: DriverLoad = { ...TRACKED, status: "tracking" };

  it("AC-23.1 opens the trip from the snapshot offline, shows the notice, runs tracking and retries every 30 s", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", "network", ok({ load: TRACKING_LOAD }), ok(NONE));
    http.script("GET /driver/wallet", ok(WALLET), ok(WALLET));
    mockGetActive.mockResolvedValue({
      loadId: TRACKING_LOAD.id,
      userId: DRIVER_SESSION.user.id,
    });
    mockGetLoadSnapshot.mockResolvedValue(TRACKING_LOAD);
    await renderWithAuth(store, { initialUrl: "/" });
    await flush();
    await flush();

    expect(mockGetLoadSnapshot).toHaveBeenCalledWith(DRIVER_SESSION.user.id);
    expect(screen.getAllByText("Entrega").length).toBeGreaterThan(0);
    expect(screen.getAllByText(TRACKING_LOAD.dropoff.address).length).toBeGreaterThan(0);
    expect(screen.getByText(OFFLINE_TEXT)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();
    expect(screen.queryByLabelText("Código da carga")).toBeNull();

    await advance(29_999);
    expect(http.callsTo("GET /driver/load")).toHaveLength(1);
    await advance(1);
    await flush();
    await flush();

    expect(http.callsTo("GET /driver/load").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
    expect(mockSetLoadSnapshot).toHaveBeenCalledWith(DRIVER_SESSION.user.id, TRACKING_LOAD);
  });

  it("AC-23.1 uses the snapshot and keeps the 30 s retry on a 502", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", { status: 502, body: { code: "internal_error" } }, "network");
    http.script("GET /driver/wallet", ok(WALLET));
    mockGetActive.mockResolvedValue({
      loadId: TRACKING_LOAD.id,
      userId: DRIVER_SESSION.user.id,
    });
    mockGetLoadSnapshot.mockResolvedValue(TRACKING_LOAD);
    await renderWithAuth(store, { initialUrl: "/" });
    await flush();
    await flush();

    expect(screen.getAllByText(TRACKING_LOAD.dropoff.address).length).toBeGreaterThan(0);
    expect(screen.getByText(OFFLINE_TEXT)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Fotografar canhoto" })).toBeOnTheScreen();

    await advance(29_999);
    expect(http.callsTo("GET /driver/load")).toHaveLength(1);
    await advance(1);
    await flush();
    expect(http.callsTo("GET /driver/load").length).toBeGreaterThanOrEqual(2);
  });

  it("AC-23.1 does not rewrite the snapshot when a failing reload follows the end of the trip", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", ok({ load: TRACKING_LOAD }), "network");
    http.script("GET /driver/wallet", ok(WALLET));
    const route = `POST /driver/loads/${TRACKING_LOAD.id}/interrupt`;
    http.script(route, ok(LAST_INTERRUPTED));
    await renderWithAuth(store, { initialUrl: "/" });
    await flush();
    await flush();

    expect(mockSetLoadSnapshot).toHaveBeenCalledWith(DRIVER_SESSION.user.id, TRACKING_LOAD);
    const persistedCalls = mockSetLoadSnapshot.mock.calls.length;
    await fireEvent.press(screen.getByRole("button", { name: "Interromper a viagem" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Interromper viagem" }));
    await flush();
    await flush();

    expect(http.callsTo(route)).toHaveLength(1);
    expect(http.callsTo("GET /driver/load").length).toBeGreaterThanOrEqual(2);
    expect(mockSetLoadSnapshot).toHaveBeenCalledTimes(persistedCalls);
  });

  it("AC-23.1 drops the in-memory offline trip when it ends and the reload still fails", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", "network", "network");
    http.script("GET /driver/wallet", ok(WALLET));
    const route = `POST /driver/loads/${TRACKING_LOAD.id}/interrupt`;
    http.script(route, ok(LAST_INTERRUPTED));
    mockGetActive.mockResolvedValue({
      loadId: TRACKING_LOAD.id,
      userId: DRIVER_SESSION.user.id,
    });
    mockGetLoadSnapshot.mockResolvedValue(TRACKING_LOAD);
    await renderWithAuth(store, { initialUrl: "/" });
    await flush();
    await flush();

    expect(screen.getAllByText(TRACKING_LOAD.dropoff.address).length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole("button", { name: "Interromper a viagem" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Interromper viagem" }));
    await flush();
    await flush();

    expect(http.callsTo(route)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Fotografar canhoto" })).toBeNull();
    expect(screen.getByLabelText("Código da carga")).toBeOnTheScreen();
  });

  it("AC-23.1 removes the snapshot when the API answers no active load or 404", async () => {
    const first = createTestStore({ session: DRIVER_SESSION });
    first.http.script("GET /driver/load", ok(NONE));
    first.http.script("GET /driver/wallet", ok(WALLET));
    const firstApp = await renderWithAuth(first.store, { initialUrl: "/" });
    await flush();
    expect(mockRemoveLoadSnapshot).toHaveBeenCalled();
    await firstApp.unmount();

    mockRemoveLoadSnapshot.mockClear();
    const second = createTestStore({ session: DRIVER_SESSION });
    second.http.script("GET /driver/load", {
      status: 404,
      body: { code: "not_found" },
    });
    second.http.script("GET /driver/wallet", ok(WALLET));
    await renderWithAuth(second.store, { initialUrl: "/" });
    await flush();
    expect(mockRemoveLoadSnapshot).toHaveBeenCalled();
  });
});

describe("AC-05.3 — Erros do código", () => {
  it("AC-05.3 refuses a malformed code on the device and never calls preview", async () => {
    const { http } = await openHome();

    await fireEvent.changeText(screen.getByLabelText("Código da carga"), "abc");
    await fireEvent.press(screen.getByRole("button", { name: "Ver carga" }));
    await flush();

    expect(screen.getByText("O código tem 12 letras e números.")).toBeOnTheScreen();
    expect(http.callsTo("POST /driver/load/preview")).toHaveLength(0);
  });

  it("AC-05.3 preview 404 invalid_code shows the single not-found message", async () => {
    await openPreviewWith({ status: 404, body: { code: "invalid_code" } });

    expect(screen.getByText("Código não encontrado ou já usado")).toBeOnTheScreen();
    expect(
      screen.getByText(
        "Confira as letras e os números. Depois de muitos erros seguidos, o app pausa por um tempo.",
      ),
    ).toBeOnTheScreen();
  });

  it("AC-05.3 preview 429 with Retry-After shows the wait and disables Ver carga", async () => {
    await openPreviewWith({
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "900" },
    });

    expect(screen.getByText("Muitos códigos errados")).toBeOnTheScreen();
    expect(screen.getByText(/^Tente de novo às \d{2}:\d{2}\.$/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Ver carga" })).toBeDisabled();
  });

  it("AC-05.3 preview 409 driver_has_active_load explains the active load", async () => {
    await openPreviewWith({ status: 409, body: { code: "driver_has_active_load" } });

    expect(screen.getByText("Você já tem uma carga ativa")).toBeOnTheScreen();
    expect(screen.getByText("Conclua ou desista dela para pegar outra.")).toBeOnTheScreen();
  });
});

describe("AC-24.7 — Carga vinculada se atualiza", () => {
  it("AC-24.7 refetches a linked load every 60 s, shows the load name and the corrected address, with one timer", async () => {
    const base = LINKED.load as DriverLoad;
    const initial: DriverActiveLoad = { load: { ...base, name: "NF 4821" } };
    const newDropoff = { address: "Rua Nova, 20", lat: -23.95, lng: -46.35 };
    const changed: DriverActiveLoad = {
      load: {
        ...base,
        name: "NF 4821",
        dropoff: newDropoff,
        addressChanges: [
          {
            field: "dropoff",
            from: base.dropoff,
            to: newDropoff,
            at: "2026-12-18T12:00:00.000Z",
          },
        ],
      },
    };
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", ok(initial), ok(changed), ok(NONE));
    http.script("GET /driver/wallet", ok(WALLET));
    await renderWithAuth(store, { initialUrl: "/" });

    expect(screen.getByText("NF 4821")).toBeOnTheScreen();
    expect(http.callsTo("GET /driver/load")).toHaveLength(1);

    await advance(59_999);
    expect(http.callsTo("GET /driver/load")).toHaveLength(1);
    await advance(1);
    await flush();

    expect(http.callsTo("GET /driver/load")).toHaveLength(2);
    expect(screen.getByText("O embarcador corrigiu a entrega")).toBeOnTheScreen();
    expect(screen.getByText("de Porto de Santos → para Rua Nova, 20")).toBeOnTheScreen();
    expect(screen.getByText("Rua Nova, 20")).toBeOnTheScreen();

    await advance(59_999);
    expect(http.callsTo("GET /driver/load")).toHaveLength(2);
    await advance(1);
    await flush();
    expect(http.callsTo("GET /driver/load")).toHaveLength(3);
    expect(screen.queryByText("NF 4821")).toBeNull();
  });
});

describe("AC-05.2 — Carga vinculada e desistir", () => {
  const WITHDRAW = "POST /driver/loads/1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d/withdraw";

  async function openLinked() {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", ok(LINKED), ok(NONE));
    http.script("GET /driver/wallet", ok(WALLET));
    http.script(WITHDRAW, ok(NONE));
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("button", { name: "Desistir da carga" }));
    await flush();
    return { store, http };
  }

  it("AC-05.2 Desistir da carga asks for confirmation and Voltar closes without an API call", async () => {
    const { http } = await openLinked();

    expect(screen.getByText("Desistir da carga?")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Confirmar desistência" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen.queryByText("Desistir da carga?")).toBeNull();
    expect(http.callsTo(WITHDRAW)).toHaveLength(0);
  });

  it("AC-05.2 Confirmar desistência posts the withdraw for the linked load", async () => {
    const { http } = await openLinked();

    expect(screen.getByText("Desistir da carga?")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Confirmar desistência" }));
    await flush();

    expect(http.callsTo(WITHDRAW)).toHaveLength(1);
  });

  it("AC-05.2 shows a failure to give up the load inside the dialog and clears it on Voltar", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", ok(LINKED));
    http.script("GET /driver/wallet", ok(WALLET));
    http.script(WITHDRAW, "network");
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.press(screen.getByRole("button", { name: "Desistir da carga" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Confirmar desistência" }));
    await flush();

    const error = screen.getByText(
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    );
    expect(error).toBeOnTheScreen();
    let node = error.parent;
    let inDialog = false;
    while (node !== null) {
      if (node.props.accessibilityViewIsModal === true) {
        inDialog = true;
        break;
      }
      node = node.parent;
    }
    expect(inDialog).toBe(true);
    expect(screen.getByText("Desistir da carga?")).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen.queryByText("Desistir da carga?")).toBeNull();
    expect(
      screen.queryByText(
        "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
      ),
    ).toBeNull();
  });
});
