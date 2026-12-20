import type { Load } from "@rastreio/shared";
import { ExpoRoot } from "expo-router/build/ExpoRoot";
import { getMockContext } from "expo-router/build/testing-library/mock-config";
import { act } from "react";
import { useWindowDimensions } from "react-native";
import type { SessionStore } from "@/features/auth/session-store";
import { AppRoot } from "@/navigation/app-root";
import { click, mount } from "@/test/render-dom";
import { createTestStore, SHIPPER_SESSION } from "@/test/render-with-auth";

// Project `web` (jsdom): renders the real routes with react-native-web and reads the DOM.
// RNTL's test renderer does not support react-native-web's Text, so the router is mounted with
// React DOM and the screen is queried through the document.

jest.mock("react-native-web/dist/exports/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 1280, height: 900, scale: 1, fontScale: 1 })),
}));

// The load detail imports Leaflet's stylesheet; jest has no CSS transformer.
jest.mock("leaflet/dist/leaflet.css", () => ({}));

// expo-constants reads app.config.ts (which needs EXPO_PUBLIC_API_URL) when transformed; the
// router only reads its defaults.
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const PICKUP = { label: "Avenida Paulista, 1000 - São Paulo, SP", lat: -23.5, lng: -46.6 };
const DROPOFF = { label: "Porto de Santos - Santos, SP", lat: -23.9, lng: -46.3 };

function makeLoad(id: string, name: string, code: string): Load {
  return {
    id,
    status: "paid",
    outcome: null,
    name,
    priceCents: 1500,
    creditAppliedCents: 0,
    pickup: { address: PICKUP.label, lat: PICKUP.lat, lng: PICKUP.lng },
    dropoff: { address: DROPOFF.label, lat: DROPOFF.lat, lng: DROPOFF.lng },
    createdAt: "2026-12-07T12:00:00.000Z",
    paidAt: "2026-12-07T12:05:00.000Z",
    code,
    pix: null,
    timeline: [],
    live: null,
    driverFirstName: null,
  };
}

const LOAD_A = makeLoad("1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d", "Carga Alfa", "K7PM4QXR9TWD");
const LOAD_B = makeLoad("2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e", "Carga Beta", "M4TC7WRK2PDY");

function setViewport(width: number): void {
  jest.mocked(useWindowDimensions).mockReturnValue({
    width,
    height: 900,
    scale: 1,
    fontScale: 1,
  });
}

function storeFor() {
  const created = createTestStore({ session: SHIPPER_SESSION });
  // The hydrate's /auth/me and the account focus re-read both settle with the same account.
  const me = { status: 200, body: { user: SHIPPER_SESSION.user } };
  created.http.script("GET /auth/me", me, me);
  return created;
}

async function openApp(options: { store: SessionStore; width: number }): Promise<void> {
  process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
  setViewport(options.width);
  const initialUrl = "/";
  window.history.replaceState(null, "", initialUrl);
  await options.store.hydrate();
  const context = getMockContext({
    appDir: "src/app",
    overrides: { _layout: () => <AppRoot store={options.store} /> },
  });
  await mount(<ExpoRoot context={context} location={initialUrl} />);
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

async function waitFor<T>(probe: () => T | null, description: string): Promise<T> {
  const deadline = Date.now() + 1000;
  for (;;) {
    const immediate = probe();
    if (immediate !== null) {
      return immediate;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }
    // Let the router, fetches and React effects settle inside act.
    await settle();
  }
}

const text = (): string => document.body.textContent ?? "";

function selectedRegion(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[aria-label="Carga selecionada"]');
}

function currentRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[aria-current="true"]'));
}

function rowFor(title: string): HTMLElement {
  const match = Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).find(
    (element) => (element.textContent ?? "").includes(title),
  );
  if (match === undefined) {
    throw new Error(`No row for ${title}`);
  }
  return match;
}

describe("AC-04.2 — Lista e detalhe lado a lado no site largo", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
  });

  it("AC-04.2 em 1280 px mostra a lista e a carga selecionada, e clicar em outra linha troca a seleção", async () => {
    const { store, http } = storeFor();
    http.script("GET /loads", { status: 200, body: { loads: [LOAD_A, LOAD_B] } });
    http.script(
      `GET /loads/${LOAD_A.id}`,
      { status: 200, body: LOAD_A },
      { status: 200, body: LOAD_A },
    );
    http.script(
      `GET /loads/${LOAD_B.id}`,
      { status: 200, body: LOAD_B },
      { status: 200, body: LOAD_B },
    );
    await openApp({ store, width: 1280 });

    await waitFor(() => {
      const region = selectedRegion();
      return region !== null && (region.textContent ?? "").includes("Carga Alfa") ? true : null;
    }, "the selected region with Carga Alfa");
    expect(text()).toContain("Carga Alfa");
    expect(text()).toContain("Carga Beta");

    const initial = currentRows();
    expect(initial).toHaveLength(1);
    expect(initial[0]?.textContent).toContain("Carga Alfa");
    expect(rowFor("Carga Alfa").getAttribute("aria-current")).toBe("true");
    expect(rowFor("Carga Beta").getAttribute("aria-current")).not.toBe("true");

    await click(rowFor("Carga Beta"));
    await waitFor(() => {
      const region = selectedRegion();
      return region !== null && (region.textContent ?? "").includes("Carga Beta") ? true : null;
    }, "the selected region with Carga Beta");

    const moved = currentRows();
    expect(moved).toHaveLength(1);
    expect(moved[0]?.textContent).toContain("Carga Beta");
    expect(rowFor("Carga Beta").getAttribute("aria-current")).toBe("true");
    expect(rowFor("Carga Alfa").getAttribute("aria-current")).not.toBe("true");
    expect(selectedRegion()?.textContent ?? "").not.toContain("Carga Alfa");
  });

  it("AC-04.2 em 500 px mostra só a lista, sem a região da carga selecionada", async () => {
    const { store, http } = storeFor();
    http.script("GET /loads", { status: 200, body: { loads: [LOAD_A, LOAD_B] } });
    await openApp({ store, width: 500 });

    await waitFor(
      () => (text().includes("Carga Alfa") && text().includes("Carga Beta") ? true : null),
      "the load list",
    );
    await settle();
    expect(selectedRegion()).toBeNull();
    expect(currentRows()).toHaveLength(0);
  });

  it("AC-06.5 o botão Corrigir endereços do detalhe abre a tela de correção", async () => {
    const editable: Load = { ...LOAD_A, addressEditsLeft: 2 };
    const { store, http } = storeFor();
    http.script("GET /loads", { status: 200, body: { loads: [editable, LOAD_B] } });
    http.script(
      `GET /loads/${editable.id}`,
      { status: 200, body: editable },
      { status: 200, body: editable },
    );
    http.script(
      `GET /loads/${LOAD_B.id}`,
      { status: 200, body: LOAD_B },
      { status: 200, body: LOAD_B },
    );
    await openApp({ store, width: 1280 });

    await waitFor(() => {
      const region = selectedRegion();
      return region !== null && (region.textContent ?? "").includes("2 correções restantes")
        ? true
        : null;
    }, "the selected region with Corrigir endereços");
    const editButton = Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).find(
      (element) => (element.textContent ?? "") === "Corrigir endereços",
    );
    if (editButton === undefined) {
      throw new Error("No Corrigir endereços button");
    }

    await click(editButton);
    await waitFor(
      () => (text().includes("Salvar correção") ? true : null),
      "the edit addresses screen",
    );
    expect(window.location.pathname).toBe(`/loads/${editable.id}/edit-addresses`);
    expect(text()).toContain("Coleta: Avenida Paulista, 1000 - São Paulo, SP");
    expect(text()).toContain("Entrega: Porto de Santos - Santos, SP");
  });
});
