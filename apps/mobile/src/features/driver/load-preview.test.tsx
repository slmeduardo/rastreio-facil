import type { DriverActiveLoad, DriverLoadPreview, Wallet } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, DRIVER_SESSION, flush, renderWithAuth } from "@/test/render-with-auth";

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
  availableCents: 0,
  pendingCents: 0,
  expectedCents: 0,
  emailVerified: true,
  payout: null,
  blockedUntil: null,
  feeCents: 100,
  history: [],
};

const PREVIEW: DriverLoadPreview = {
  pickup: { address: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 },
  dropoff: { address: "Porto de Santos", lat: -23.9, lng: -46.3 },
  distanceMeters: 72000,
  rewardCents: 700,
  name: null,
};

const ok = (body: unknown) => ({ status: 200, body });

async function openPreview() {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/load", ok(NONE));
  http.script("GET /driver/wallet", ok(WALLET));
  http.script("POST /driver/load/preview", ok(PREVIEW));
  await renderWithAuth(store, { initialUrl: "/" });

  await fireEvent.changeText(screen.getByLabelText("Código da carga"), "abcd-efgh-2345");
  await fireEvent.press(screen.getByRole("button", { name: "Ver carga" }));
  await flush();
  return { store, http };
}

describe("AC-05.2 — Prévia não vincula", () => {
  it("AC-05.2 Ver carga shows the preview and does not link or keep the tabs", async () => {
    const { http } = await openPreview();

    const previewCalls = http.callsTo("POST /driver/load/preview");
    expect(previewCalls).toHaveLength(1);
    expect(JSON.parse(previewCalls[0]?.init.body ?? "")).toEqual({ code: "ABCDEFGH2345" });

    expect(screen.getByText("Carga encontrada")).toBeOnTheScreen();
    expect(screen.getAllByText(/Você ganha se concluir/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/R\$\s7,00/).length).toBeGreaterThan(0);
    expect(screen.getByText(/≈\s*72\s*km/)).toBeOnTheScreen();
    expect(screen.getByText(/Agora nenhum dinheiro se move\./)).toBeOnTheScreen();
    expect(screen.getAllByText(/Avenida Paulista, 1000/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Porto de Santos/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Pegar esta carga" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Agora não" })).toBeOnTheScreen();

    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(http.callsTo("POST /driver/load")).toHaveLength(0);
  });

  it("AC-05.2 Agora não returns to Início without linking", async () => {
    const { http } = await openPreview();

    await fireEvent.press(screen.getByRole("button", { name: "Agora não" }));
    await flush();

    expect(screen.getByText(/Tem um código de carga\?/)).toBeOnTheScreen();
    expect(http.callsTo("POST /driver/load")).toHaveLength(0);
  });

  it("AC-05.2 Pegar esta carga adopts the linked load before the background reload answers", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", ok(NONE), "hold");
    http.script("GET /driver/wallet", ok(WALLET));
    http.script("POST /driver/load/preview", ok(PREVIEW));
    http.script("POST /driver/load", ok(LINKED));
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.changeText(screen.getByLabelText("Código da carga"), "abcd-efgh-2345");
    await fireEvent.press(screen.getByRole("button", { name: "Ver carga" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Pegar esta carga" }));
    await flush();

    expect(screen.getByText("Carga vinculada")).toBeOnTheScreen();
    expect(http.callsTo("GET /driver/load")).toHaveLength(2);
  });

  it("AC-05.2 Pegar esta carga posts the code, reloads the linked load and restores the tabs", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", ok(NONE), ok(LINKED));
    http.script("GET /driver/wallet", ok(WALLET));
    http.script("POST /driver/load/preview", ok(PREVIEW));
    http.script("POST /driver/load", ok(LINKED));
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.changeText(screen.getByLabelText("Código da carga"), "abcd-efgh-2345");
    await fireEvent.press(screen.getByRole("button", { name: "Ver carga" }));
    await flush();

    await fireEvent.press(screen.getByRole("button", { name: "Pegar esta carga" }));
    await flush();
    await flush();

    const linkCalls = http.callsTo("POST /driver/load");
    expect(linkCalls).toHaveLength(1);
    expect(JSON.parse(linkCalls[0]?.init.body ?? "")).toEqual({ code: "ABCDEFGH2345" });
    expect(http.callsTo("GET /driver/load").length).toBeGreaterThanOrEqual(2);

    expect(screen.getByText("Carga vinculada")).toBeOnTheScreen();
    expect(screen.getAllByText(/Vá até a coleta/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Desistir da carga" })).toBeOnTheScreen();
    expect(screen.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Início",
      "Carteira",
      "Conta",
    ]);
  });
});
