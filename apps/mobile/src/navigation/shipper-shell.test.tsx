import type { Load } from "@rastreio/shared";
import { fireEvent, screen } from "expo-router/testing-library";
import { createTestStore, flush, renderWithAuth, SHIPPER_SESSION } from "@/test/render-with-auth";

const PICKUP = { label: "Avenida Paulista, 1000", lat: -23.5, lng: -46.6 };
const DROPOFF = { label: "Porto de Santos", lat: -23.9, lng: -46.3 };
const LOAD: Load = {
  id: "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
  status: "paid",
  outcome: null,
  priceCents: 1500,
  creditAppliedCents: 0,
  pickup: { address: PICKUP.label, lat: PICKUP.lat, lng: PICKUP.lng },
  dropoff: { address: DROPOFF.label, lat: DROPOFF.lat, lng: DROPOFF.lng },
  createdAt: "2026-12-07T12:00:00.000Z",
  paidAt: "2026-12-07T12:05:00.000Z",
  code: "ABCDEFGH2345",
  pix: null,
};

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
