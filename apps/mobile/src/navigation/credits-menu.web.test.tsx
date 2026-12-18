import type { AuthResponse, ShipperCredits } from "@rastreio/shared";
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

// The load screen imports Leaflet's stylesheet; jest has no CSS transformer.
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

const EMPTY_CREDITS: ShipperCredits = { balanceCents: 0, entries: [] };

function storeFor(session: AuthResponse) {
  const created = createTestStore({ session });
  // The hydrate's /auth/me and the account focus re-read both settle with the same account.
  const me = { status: 200, body: { user: session.user } };
  created.http.script("GET /auth/me", me, me);
  return created;
}

async function openApp(options: { store: SessionStore; initialUrl: string }): Promise<void> {
  process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
  window.history.replaceState(null, "", options.initialUrl);
  await options.store.hydrate();
  const context = getMockContext({
    appDir: "src/app",
    overrides: { _layout: () => <AppRoot store={options.store} /> },
  });
  await mount(<ExpoRoot context={context} location={options.initialUrl} />);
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

function navigation(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="navigation"]');
}

async function waitForNavigation(): Promise<HTMLElement> {
  return waitFor(navigation, "the top menu");
}

function elementWithRoleAndText(root: ParentNode, role: string, label: string): HTMLElement | null {
  return (
    Array.from(root.querySelectorAll<HTMLElement>(`[role="${role}"]`)).find(
      (element) => (element.textContent ?? "").trim() === label,
    ) ?? null
  );
}

function requireElement(element: HTMLElement | null, description: string): HTMLElement {
  if (element === null) {
    throw new Error(`No ${description}`);
  }
  return element;
}

function currentLabels(nav: HTMLElement): string[] {
  return Array.from(nav.querySelectorAll<HTMLElement>('[aria-current="page"]')).map((element) =>
    (element.textContent ?? "").trim(),
  );
}

const text = (): string => document.body.textContent ?? "";

describe("AC-04.14 — Créditos no menu do topo do site largo", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
    jest.mocked(useWindowDimensions).mockReturnValue({
      width: 1280,
      height: 900,
      scale: 1,
      fontScale: 1,
    });
  });

  it("AC-04.14 em 1280 px Créditos fica entre Histórico e Conta e abre /credits marcado como atual", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    http.script("GET /loads", { status: 200, body: { loads: [] } });
    http.script("GET /credits", { status: 200, body: EMPTY_CREDITS });
    await openApp({ store, initialUrl: "/" });

    const nav = await waitForNavigation();
    const links = Array.from(nav.querySelectorAll<HTMLElement>('[role="link"]')).map((element) =>
      (element.textContent ?? "").trim(),
    );
    const historyIndex = links.indexOf("Histórico");
    const creditsIndex = links.indexOf("Créditos");
    const accountIndex = links.indexOf("Conta");
    expect(historyIndex).toBeGreaterThanOrEqual(0);
    expect(creditsIndex).toBeGreaterThan(historyIndex);
    expect(accountIndex).toBeGreaterThan(creditsIndex);

    await click(requireElement(elementWithRoleAndText(nav, "link", "Créditos"), "Créditos link"));
    await waitFor(
      () => (window.location.pathname === "/credits" ? true : null),
      "the credits path",
    );
    await waitFor(
      () => (currentLabels(nav).includes("Créditos") ? true : null),
      "Créditos current",
    );
    await waitFor(() => (text().includes("Saldo de crédito") ? true : null), "the credits page");

    expect(window.location.pathname).toBe("/credits");
    expect(currentLabels(nav)).toEqual(["Créditos"]);
    // A section of the menu: the menu is the way out, so the page title has no back button.
    expect(document.querySelector('[aria-label="Voltar"]')).toBeNull();
  });
});
