import type { Load } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import {
  createTestStore,
  flush,
  renderWithAuth,
  SHIPPER,
  SHIPPER_NAMED,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";

const PICKUP = { label: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 };
const DROPOFF = { label: "Porto de Santos", lat: -23.9, lng: -46.3 };
const LOAD: Load = {
  id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
  status: "paid",
  outcome: null,
  name: null,
  priceCents: 1500,
  creditAppliedCents: 0,
  pickup: { address: PICKUP.label, lat: PICKUP.lat, lng: PICKUP.lng },
  dropoff: { address: DROPOFF.label, lat: DROPOFF.lat, lng: DROPOFF.lng },
  createdAt: "2026-12-07T12:00:00.000Z",
  paidAt: "2026-12-07T12:05:00.000Z",
  code: "ABCDEFGH2345",
  pix: null,
  timeline: [],
  live: null,
  driverFirstName: null,
};

const ACTIVE_LOAD: Load = {
  ...LOAD,
  id: "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e",
  pickup: { address: "Rua Ativa, 10", lat: -23.5, lng: -46.6 },
};
const EXPIRED_LOAD: Load = {
  ...LOAD,
  id: "3c4d5e6f-7a8b-4c9d-8e0f-3a4b5c6d7e8f",
  status: "payment_expired",
  paidAt: null,
  code: null,
  pickup: { address: "Rua Vencida, 20", lat: -23.5, lng: -46.6 },
};
const CLOSED_LOAD: Load = {
  ...LOAD,
  id: "4d5e6f7a-8b9c-4d0e-9f1a-4b5c6d7e8f9a",
  status: "closed",
  outcome: "completed",
  code: null,
  pickup: { address: "Rua Encerrada, 30", lat: -23.5, lng: -46.6 },
};

const loadRowText = (load: Load) => `${load.pickup.address} → ${load.dropoff.address}`;

describe("AC-02.5 — shipper tabs in the app (narrow)", () => {
  it("AC-02.5 shows Início, Cargas and Conta in a tablist, with Início selected", async () => {
    const { store } = createTestStore({ session: SHIPPER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });

    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Cargas", selected: false })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Conta", selected: false })).toBeOnTheScreen();
  });

  it("AC-02.5 titles / as Cargas ativas and /account as Minha conta", async () => {
    const { store } = createTestStore({ session: SHIPPER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });

    expect(screen.getByRole("header", { name: "Cargas ativas" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();

    expect(screen).toHavePathname("/account");
    expect(screen.getByRole("tab", { name: "Conta", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Minha conta" })).toBeOnTheScreen();
  });

  it("AC-03.2 a shipper with a name sees the company name and the full email below on Início", async () => {
    const { store } = createTestStore({
      session: { ...SHIPPER_SESSION, user: SHIPPER_NAMED },
    });
    await renderWithAuth(store, { initialUrl: "/" });

    expect(screen.getByText(`Transportes Alvorada\n${SHIPPER.email}`)).toBeOnTheScreen();
    expect(screen.queryByText(`Você entrou como ${SHIPPER.email}`)).toBeNull();
    expect(screen.queryByText(/^Olá, /)).toBeNull();
  });

  it("AC-03.2 a shipper without a name sees Você entrou como {email} on Início", async () => {
    const { store } = createTestStore({ session: SHIPPER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });

    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
  });

  it("AC-03.2 Minha conta shows the company name as the header subtitle", async () => {
    const { store } = createTestStore({
      session: { ...SHIPPER_SESSION, user: SHIPPER_NAMED },
    });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();

    expect(screen).toHavePathname("/account");
    expect(screen.getByRole("header", { name: "Minha conta" })).toBeOnTheScreen();
    // One in the header subtitle, one in the Nome row.
    expect(screen.getAllByText("Transportes Alvorada")).toHaveLength(2);
  });

  it("AC-03.2 Minha conta without a name shows the email as the header subtitle", async () => {
    const { store } = createTestStore({ session: SHIPPER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();

    expect(screen).toHavePathname("/account");
    // One in the header subtitle, one in the E-mail row.
    expect(screen.getAllByText(SHIPPER.email)).toHaveLength(2);
    expect(screen.getByText("Adicionar nome")).toBeOnTheScreen();
  });

  it("AC-02.5 a shipper at /wallet ends at /", async () => {
    const { store } = createTestStore({ session: SHIPPER_SESSION });
    await renderWithAuth(store, { initialUrl: "/wallet" });

    expect(screen).toHavePathname("/");
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Cargas ativas" })).toBeOnTheScreen();
  });

  it("AC-02.5 Cargas opens /history with the load list", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    const list = { status: 200, body: { loads: [LOAD] } };
    http.script("GET /loads", list, list);
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.press(screen.getByRole("tab", { name: "Cargas" }));
    await flush();

    expect(screen).toHavePathname("/history");
    expect(screen.getByRole("tab", { name: "Cargas", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Cargas" })).toBeOnTheScreen();
    expect(screen.getByText("Avenida Paulista, 1000 → Porto de Santos")).toBeOnTheScreen();
  });
});

// The active-loads filter is on the site (rule 1: the app shows the shipper a notice on Início):
// see shipper-shell.web.test.tsx.
describe("AC-02.6 — a load opened directly, and history", () => {
  it("AC-02.6 /loads/<id> opened directly shows the load and Voltar leads to / titled Cargas ativas", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script(`GET /loads/${LOAD.id}`, { status: 200, body: LOAD });
    http.script("GET /loads", { status: 200, body: { loads: [LOAD] } });
    await renderWithAuth(store, { initialUrl: `/loads/${LOAD.id}` });

    expect(screen.getByLabelText("Código A B C D   E F G H   2 3 4 5")).toBeOnTheScreen();
    const headerBack = screen.getAllByRole("button", { name: "Voltar" })[0];
    if (headerBack === undefined) {
      throw new Error("no header Voltar");
    }
    await fireEvent.press(headerBack);
    await flush();

    expect(screen).toHavePathname("/");
    expect(screen.getByRole("header", { name: "Cargas ativas" })).toBeOnTheScreen();
  });

  it("AC-02.6 Histórico shows every load, including closed and payment-expired ones", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script("GET /loads", {
      status: 200,
      body: { loads: [ACTIVE_LOAD, EXPIRED_LOAD, CLOSED_LOAD] },
    });
    await renderWithAuth(store, { initialUrl: "/history" });

    expect(screen.getByRole("header", { name: "Cargas" })).toBeOnTheScreen();
    expect(screen.getByText(loadRowText(ACTIVE_LOAD))).toBeOnTheScreen();
    expect(screen.getByText(loadRowText(EXPIRED_LOAD))).toBeOnTheScreen();
    expect(screen.getByText(loadRowText(CLOSED_LOAD))).toBeOnTheScreen();
  });
});
