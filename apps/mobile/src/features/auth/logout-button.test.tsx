import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, DRIVER_SESSION, flush, renderWithAuth } from "@/test/render-with-auth";

const mockGetActive = jest.fn(async (): Promise<{ loadId: string; userId: string } | null> => null);
const mockCount = jest.fn(async () => 0);
const mockGetReceipt = jest.fn(async (): Promise<unknown> => null);

jest.mock("@/features/tracking/tracking-store", () => ({
  trackingStore: {
    getActive: () => mockGetActive(),
    count: () => mockCount(),
    getReceipt: () => mockGetReceipt(),
    setActive: jest.fn(async () => {}),
    setLoadSnapshot: jest.fn(async () => {}),
    getLoadSnapshot: jest.fn(async () => null),
    removeLoadSnapshot: jest.fn(async () => {}),
    add: jest.fn(async () => {}),
    oldest: jest.fn(async () => []),
    remove: jest.fn(async () => {}),
    setReceipt: jest.fn(async () => true),
    removeReceipt: jest.fn(async () => {}),
    setReceiptRefusal: jest.fn(async () => {}),
    getReceiptRefusal: jest.fn(async () => null),
    removeReceiptRefusal: jest.fn(async () => {}),
    clear: jest.fn(async () => {}),
  },
}));

const LOSS_MESSAGE =
  "Você tem um canhoto ou pontos de rastreio que ainda não foram enviados. Se sair agora, eles se perdem e a entrega pode ficar sem comprovação.";

beforeEach(() => {
  jest.clearAllMocks();
  mockGetActive.mockResolvedValue(null);
  mockCount.mockResolvedValue(0);
  mockGetReceipt.mockResolvedValue(null);
});

async function openAccount() {
  const t = createTestStore({ session: DRIVER_SESSION });
  await renderWithAuth(t.store, { initialUrl: "/account" });
  return t;
}

describe("AC-23.4 — Sair com dados na fila", () => {
  it.each<
    [
      string,
      { active: { loadId: string; userId: string } | null; points: number; receipt: unknown },
    ]
  >([
    [
      "active tracking",
      {
        active: { loadId: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d", userId: DRIVER_SESSION.user.id },
        points: 0,
        receipt: null,
      },
    ],
    ["queued points", { active: null, points: 2, receipt: null }],
    [
      "a queued receipt",
      {
        active: null,
        points: 0,
        receipt: {
          takenAt: "2026-12-19T12:00:00.000Z",
          lat: -23.9,
          lng: -46.3,
          photoBase64: "/9j/",
        },
      },
    ],
  ])("AC-23.4 %s asks for confirmation and Voltar keeps the session", async (_label, pending) => {
    mockGetActive.mockResolvedValue(pending.active);
    mockCount.mockResolvedValue(pending.points);
    mockGetReceipt.mockResolvedValue(pending.receipt);
    const t = await openAccount();

    await fireEvent.press(screen.getByRole("button", { name: "Sair da conta" }));
    await flush();

    expect(screen.getByText(LOSS_MESSAGE)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Sair mesmo assim" })).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();
    expect(t.session.current()).not.toBeNull();
    expect(t.http.callsTo("POST /auth/logout")).toHaveLength(0);

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen.queryByText(LOSS_MESSAGE)).toBeNull();
    expect(t.store.getState().status).toBe("signedIn");
    expect(t.session.current()).not.toBeNull();
    expect(t.http.callsTo("POST /auth/logout")).toHaveLength(0);
  });

  it("AC-23.4 Sair mesmo assim clears the device and goes to the login", async () => {
    mockCount.mockResolvedValue(1);
    const t = await openAccount();

    await fireEvent.press(screen.getByRole("button", { name: "Sair da conta" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Sair mesmo assim" }));
    await flush();

    expect(screen).toHavePathname("/login");
    expect(t.session.current()).toBeNull();
    expect(t.owner.current()).toBeNull();
    expect(t.store.getState().status).toBe("signedOut");
    expect(t.http.callsTo("POST /auth/logout")).toHaveLength(1);
  });

  it("AC-23.4 without anything pending signs out directly", async () => {
    const t = await openAccount();

    await fireEvent.press(screen.getByRole("button", { name: "Sair da conta" }));
    await flush();

    expect(screen.queryByText(LOSS_MESSAGE)).toBeNull();
    expect(screen).toHavePathname("/login");
    expect(t.session.current()).toBeNull();
    expect(t.owner.current()).toBeNull();
    expect(t.http.callsTo("POST /auth/logout")).toHaveLength(1);
  });
});
