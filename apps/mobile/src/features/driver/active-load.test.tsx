import type { DriverActiveLoad, DriverLoad, Wallet } from "@rastreio/shared";
import { screen } from "expo-router/testing-library";
import { createTestStore, DRIVER_SESSION, renderWithAuth } from "@/test/render-with-auth";

const mockGetActive = jest.fn(async (): Promise<{ loadId: string; userId: string } | null> => null);

jest.mock("@/features/tracking/tracking-store", () => ({
  trackingStore: {
    getActive: () => mockGetActive(),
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

const PICKUP = { address: "Avenida Paulista, 1000, São Paulo", lat: -23.5, lng: -46.6 };
const DROPOFF = { address: "Rua Nova, 20, Curitiba", lat: -25.43, lng: -49.27 };

const LINKED: DriverLoad = {
  id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
  status: "linked",
  name: null,
  pickup: PICKUP,
  dropoff: DROPOFF,
  rewardCents: 700,
  addressChanges: [],
  trackingEndsAt: null,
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

const ok = (body: unknown) => ({ status: 200, body });

async function openLinked(load: DriverLoad) {
  const { store, http } = createTestStore({ session: DRIVER_SESSION });
  http.script("GET /driver/load", ok({ load } satisfies DriverActiveLoad));
  http.script("GET /driver/wallet", ok(WALLET));
  await renderWithAuth(store, { initialUrl: "/" });
  return { store, http };
}

describe("AC-06.6 — Aviso de endereço corrigido ao motorista", () => {
  it("AC-06.6 mostra 'O embarcador corrigiu a entrega' com o endereço antigo e o novo", async () => {
    await openLinked({
      ...LINKED,
      addressChanges: [
        {
          field: "dropoff",
          from: { address: "Rua Velha, 10, Curitiba", lat: -25.4, lng: -49.2 },
          to: DROPOFF,
          at: "2026-12-18T12:00:00.000Z",
        },
      ],
    });

    expect(screen.getByText("O embarcador corrigiu a entrega")).toBeOnTheScreen();
    expect(
      screen.getByText("de Rua Velha, 10, Curitiba → para Rua Nova, 20, Curitiba"),
    ).toBeOnTheScreen();
  });

  it("AC-06.6 mostra 'O embarcador corrigiu a coleta' para uma correção na coleta", async () => {
    await openLinked({
      ...LINKED,
      addressChanges: [
        {
          field: "pickup",
          from: { address: "Praça Antiga, 5, São Paulo", lat: -23.5, lng: -46.6 },
          to: PICKUP,
          at: "2026-12-18T12:00:00.000Z",
        },
      ],
    });

    expect(screen.getByText("O embarcador corrigiu a coleta")).toBeOnTheScreen();
    expect(
      screen.getByText("de Praça Antiga, 5, São Paulo → para Avenida Paulista, 1000, São Paulo"),
    ).toBeOnTheScreen();
  });

  it("AC-06.6 sem correções depois do vínculo não mostra aviso", async () => {
    await openLinked(LINKED);

    expect(screen.queryByText(/O embarcador corrigiu/)).toBeNull();
    expect(screen.queryByText(/→ para/)).toBeNull();
    expect(screen.getByText("Carga vinculada")).toBeOnTheScreen();
  });
});
