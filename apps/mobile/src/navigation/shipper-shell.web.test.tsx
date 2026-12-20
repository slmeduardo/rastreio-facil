import type { AuthResponse, Load } from "@rastreio/shared";
import { router, useRootNavigationState } from "expo-router";
import { ExpoRoot } from "expo-router/build/ExpoRoot";
import { getMockContext } from "expo-router/build/testing-library/mock-config";
import { act, useEffect } from "react";
import { useWindowDimensions } from "react-native";
import type { SessionStore } from "@/features/auth/session-store";
import { AppRoot } from "@/navigation/app-root";
import { click, mount } from "@/test/render-dom";
import {
  createTestStore,
  DRIVER_NAMED,
  DRIVER_SESSION,
  SHIPPER,
  SHIPPER_NAMED,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { colors } from "@/theme";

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

function setViewport(width: number): void {
  jest.mocked(useWindowDimensions).mockReturnValue({
    width,
    height: 900,
    scale: 1,
    fontScale: 1,
  });
}

function storeFor(session: AuthResponse) {
  const created = createTestStore({ session });
  // The hydrate's /auth/me and the account focus re-read both settle with the same account.
  const me = { status: 200, body: { user: session.user } };
  created.http.script("GET /auth/me", me, me);
  return created;
}

function scriptForPath(http: ReturnType<typeof createTestStore>["http"], path: string): void {
  if (path === "/" || path === "/history") {
    http.script("GET /loads", { status: 200, body: { loads: path === "/" ? [] : [LOAD] } });
  }
  if (path === `/loads/${LOAD.id}`) {
    http.script(`GET /loads/${LOAD.id}`, { status: 200, body: LOAD });
  }
}

type ProbeState = {
  routes?: { name?: string; state?: ProbeState }[];
};
let latestNavigationState: unknown = null;

function StateProbe() {
  const state = useRootNavigationState();
  useEffect(() => {
    latestNavigationState = state;
  }, [state]);
  return null;
}

function routeNamesInStack(state: unknown): string[] {
  if (typeof state !== "object" || state === null) {
    return [];
  }
  const node = state as ProbeState;
  const names: string[] = [];
  for (const route of node.routes ?? []) {
    if (typeof route.name === "string") {
      names.push(route.name);
    }
    names.push(...routeNamesInStack(route.state));
  }
  return names;
}

async function openApp(options: {
  store: SessionStore;
  initialUrl: string;
  width: number;
}): Promise<HTMLElement> {
  process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
  setViewport(options.width);
  window.history.replaceState(null, "", options.initialUrl);
  await options.store.hydrate();
  latestNavigationState = null;
  const context = getMockContext({
    appDir: "src/app",
    overrides: {
      _layout: () => (
        <>
          <AppRoot store={options.store} />
          <StateProbe />
        </>
      ),
    },
  });
  const { container } = await mount(<ExpoRoot context={context} location={options.initialUrl} />);
  return container;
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

function tabs(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));
}

function tabNames(): string[] {
  return tabs().map((tab) => (tab.textContent ?? "").trim());
}

function selectedTabName(): string | undefined {
  return tabs()
    .find((tab) => tab.getAttribute("aria-selected") === "true")
    ?.textContent?.trim();
}

function headings(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="heading"]')).map((heading) =>
    (heading.textContent ?? "").trim(),
  );
}

async function waitForHeading(title: string): Promise<void> {
  await waitFor(() => (headings().includes(title) ? true : null), `heading ${title}`);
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

/** A tab stop: either a positive `tabIndex` (0 is the usual) or an element focusable by default. */
function isKeyboardFocusable(element: HTMLElement): boolean {
  const tag = element.tagName.toLowerCase();
  if (tag === "a" && element.hasAttribute("href")) {
    return true;
  }
  if (
    ["button", "input", "select", "textarea"].includes(tag) &&
    !element.hasAttribute("disabled")
  ) {
    return true;
  }
  return element.getAttribute("tabindex") === "0" || element.tabIndex === 0;
}

async function pressKey(element: HTMLElement, key: string): Promise<void> {
  await act(async () => {
    element.focus();
    element.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

function formCount(): number {
  return document.querySelectorAll('[aria-label="Coleta"]').length;
}

function rgbOf(hex: string): string {
  const value = hex.replace("#", "");
  const red = parseInt(value.slice(0, 2), 16);
  const green = parseInt(value.slice(2, 4), 16);
  const blue = parseInt(value.slice(4, 6), 16);
  return `rgb(${red}, ${green}, ${blue})`;
}

function nearestOpaqueBackground(element: HTMLElement): string {
  let current: HTMLElement | null = element;
  while (current !== null) {
    const background = window.getComputedStyle(current).backgroundColor;
    if (background !== "rgba(0, 0, 0, 0)" && background !== "transparent") {
      return background;
    }
    current = current.parentElement;
  }
  return "";
}

function headingWithText(title: string): HTMLElement {
  const heading =
    Array.from(document.querySelectorAll<HTMLElement>('[role="heading"]')).find(
      (element) => (element.textContent ?? "").trim() === title,
    ) ?? null;
  return requireElement(heading, `heading ${title}`);
}

describe("AC-02.4 — shipper top menu on the wide web", () => {
  const WIDE_CASES: { path: string; current: string[]; title?: string }[] = [
    { path: "/", current: ["Cargas"], title: "Cargas ativas" },
    { path: "/history", current: ["Histórico"], title: "Histórico" },
    { path: "/account", current: ["Conta"], title: "Minha conta" },
    { path: "/loads/new", current: [], title: "Nova carga" },
    { path: `/loads/${LOAD.id}`, current: ["Cargas"] },
    { path: "/delete-account", current: ["Conta"], title: "Excluir conta" },
  ];

  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
  });

  it.each(WIDE_CASES)(
    "AC-02.4 $path shows the navigation menu with $current current and no tabs",
    async ({ path, current, title }) => {
      const { store, http } = storeFor(SHIPPER_SESSION);
      scriptForPath(http, path);
      await openApp({ store, initialUrl: path, width: 1280 });

      const nav = await waitForNavigation();
      expect(nav.tagName.toLowerCase()).toBe("nav");
      expect(nav.textContent).toContain("Rastreio Fácil");
      for (const label of ["Cargas", "Histórico", "Conta"]) {
        expect(elementWithRoleAndText(nav, "link", label)).not.toBeNull();
      }
      expect(elementWithRoleAndText(nav, "button", "Nova carga")).not.toBeNull();
      expect(currentLabels(nav)).toEqual(current);
      expect(tabs()).toHaveLength(0);
      if (title !== undefined) {
        await waitForHeading(title);
      }
    },
  );

  it("AC-02.4 is wide from 640 px", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    scriptForPath(http, "/");
    await openApp({ store, initialUrl: "/", width: 640 });

    const nav = await waitForNavigation();
    expect(nav.tagName.toLowerCase()).toBe("nav");
    expect(currentLabels(nav)).toEqual(["Cargas"]);
    expect(tabs()).toHaveLength(0);
  });

  it("AC-02.4 choosing a section in the menu marks it current", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    http.script(
      "GET /loads",
      { status: 200, body: { loads: [] } },
      { status: 200, body: { loads: [] } },
    );
    await openApp({ store, initialUrl: "/", width: 1280 });

    const nav = await waitForNavigation();
    await click(requireElement(elementWithRoleAndText(nav, "link", "Histórico"), "Histórico link"));
    await waitForHeading("Histórico");

    expect(currentLabels(await waitForNavigation())).toEqual(["Histórico"]);
    expect(window.location.pathname).toBe("/history");
  });

  it("AC-02.4 Nova carga on /loads/new keeps one form, and Cargas leaves one (tabs) with nowhere to go back", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    http.script("GET /loads", { status: 200, body: { loads: [] } });
    await openApp({ store, initialUrl: "/loads/new", width: 1280 });
    await waitForHeading("Nova carga");

    const nav = await waitForNavigation();
    await click(
      requireElement(elementWithRoleAndText(nav, "button", "Nova carga"), "Nova carga button"),
    );
    await settle();
    expect(
      routeNamesInStack(latestNavigationState).filter((name) => name === "loads/new"),
    ).toHaveLength(1);
    expect(formCount()).toBe(1);

    await click(
      requireElement(
        elementWithRoleAndText(await waitForNavigation(), "link", "Cargas"),
        "Cargas link",
      ),
    );
    await waitForHeading("Cargas ativas");
    await settle();

    expect(window.location.pathname).toBe("/");
    expect(router.canGoBack()).toBe(false);
    expect(
      routeNamesInStack(latestNavigationState).filter((name) => name === "(tabs)"),
    ).toHaveLength(1);
    expect(formCount()).toBe(0);
  });
});

describe("AC-02.5 — narrow shipper and the driver have tabs, not the top menu", () => {
  const NARROW_CASES: { path: string; selected: string; title: string }[] = [
    { path: "/", selected: "Início", title: "Cargas ativas" },
    { path: "/history", selected: "Cargas", title: "Cargas" },
    { path: "/account", selected: "Conta", title: "Minha conta" },
  ];

  it.each(NARROW_CASES)(
    "AC-02.5 $path at 390 px shows the three tabs and no navigation menu",
    async ({ path, selected, title }) => {
      const { store, http } = storeFor(SHIPPER_SESSION);
      scriptForPath(http, path);
      await openApp({ store, initialUrl: path, width: 390 });

      await waitFor(() => (tabs().length === 3 ? true : null), "the three shipper tabs");
      expect(tabNames()).toEqual(["Início", "Cargas", "Conta"]);
      expect(selectedTabName()).toBe(selected);
      expect(navigation()).toBeNull();
      await waitForHeading(title);
    },
  );

  it("AC-02.5 stays narrow below 640 px", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    scriptForPath(http, "/");
    await openApp({ store, initialUrl: "/", width: 639 });

    await waitFor(() => (tabs().length === 3 ? true : null), "the three shipper tabs");
    expect(navigation()).toBeNull();
  });

  it("AC-02.5 a driver at 1280 px has the three tabs and no navigation menu", async () => {
    const { store, http } = storeFor(DRIVER_SESSION);
    http.script(
      "GET /driver/load",
      { status: 200, body: { load: null } },
      { status: 200, body: { load: null } },
    );
    await openApp({ store, initialUrl: "/", width: 1280 });

    await waitFor(() => (tabs().length === 3 ? true : null), "the three driver tabs");
    expect(tabNames()).toEqual(["Início", "Carteira", "Conta"]);
    expect(selectedTabName()).toBe("Início");
    expect(navigation()).toBeNull();
    // The phone draws the driver's own Início header; the site keeps the shared one.
    expect(document.body.textContent).toContain(`Você entrou como ${DRIVER_SESSION.user.email}`);
  });
});

describe("AC-03.2 — the name in the shipper's wide header", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
  });

  it("AC-03.2 at 1280 px Início shows the company name and the full email under Cargas ativas", async () => {
    const { store, http } = storeFor({ ...SHIPPER_SESSION, user: SHIPPER_NAMED });
    scriptForPath(http, "/");
    await openApp({ store, initialUrl: "/", width: 1280 });

    await waitForHeading("Cargas ativas");
    await waitFor(() => {
      const text = headingWithText("Cargas ativas").parentElement?.textContent ?? "";
      return text.includes("Transportes Alvorada") && text.includes(SHIPPER.email) ? true : null;
    }, "the company name and the email as subtitle");
    expect(headingWithText("Cargas ativas").parentElement?.textContent).not.toContain(
      "Você entrou como",
    );
  });

  it("AC-03.2 at 1280 px a driver with a name sees Olá, {name} and the full email on Início", async () => {
    const { store, http } = storeFor({ ...DRIVER_SESSION, user: DRIVER_NAMED });
    http.script(
      "GET /driver/load",
      { status: 200, body: { load: null } },
      { status: 200, body: { load: null } },
    );
    await openApp({ store, initialUrl: "/", width: 1280 });

    await waitForHeading("Início");
    await waitFor(() => {
      const text = headingWithText("Início").parentElement?.textContent ?? "";
      return text.includes("Olá, Ricardo") && text.includes(DRIVER_SESSION.user.email)
        ? true
        : null;
    }, "the driver greeting and the email as subtitle");
    expect(headingWithText("Início").parentElement?.textContent).not.toContain("Você entrou como");
  });

  it("AC-03.2 at 1280 px Minha conta shows the company name under its title", async () => {
    const { store, http } = storeFor({ ...SHIPPER_SESSION, user: SHIPPER_NAMED });
    scriptForPath(http, "/account");
    await openApp({ store, initialUrl: "/account", width: 1280 });

    await waitForHeading("Minha conta");
    await waitFor(
      () =>
        headingWithText("Minha conta").parentElement?.textContent?.includes("Transportes Alvorada")
          ? true
          : null,
      "the company name as subtitle",
    );
    expect(headingWithText("Minha conta").parentElement?.textContent).not.toContain("Olá,");
  });

  it("AC-03.2 at 1280 px without a name Início shows Você entrou como {email}", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    scriptForPath(http, "/");
    await openApp({ store, initialUrl: "/", width: 1280 });

    await waitForHeading("Cargas ativas");
    await waitFor(
      () =>
        headingWithText("Cargas ativas").parentElement?.textContent?.includes(
          `Você entrou como ${SHIPPER.email}`,
        )
          ? true
          : null,
      "the email subtitle",
    );
  });
});

describe("AC-02.6 — Cargas ativas on the site lists only the active loads", () => {
  const withStatus = (id: string, address: string, patch: Partial<Load>): Load => ({
    ...LOAD,
    id,
    pickup: { ...LOAD.pickup, address },
    ...patch,
  });
  const ACTIVE = withStatus("2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e", "Rua Ativa, 10", {});
  const EXPIRED = withStatus("3c4d5e6f-7a8b-4c9d-8e0f-3a4b5c6d7e8f", "Rua Vencida, 20", {
    status: "payment_expired",
    paidAt: null,
    code: null,
  });
  const CLOSED = withStatus("4d5e6f7a-8b9c-4d0e-9f1a-4b5c6d7e8f9a", "Rua Encerrada, 30", {
    status: "closed",
    outcome: "completed",
    code: null,
  });
  const text = () => document.body.textContent ?? "";

  it.each([1280, 390])("AC-02.6 at %i px hides closed and payment-expired loads", async (width) => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    http.script("GET /loads", { status: 200, body: { loads: [ACTIVE, EXPIRED, CLOSED] } });
    await openApp({ store, initialUrl: "/", width });

    await waitFor(() => (text().includes("Rua Ativa, 10") ? true : null), "the active load");
    expect(text()).not.toContain("Rua Vencida, 20");
    expect(text()).not.toContain("Rua Encerrada, 30");
    expect(text()).not.toContain("Nenhuma carga ativa.");
  });

  it("AC-02.6 says Nenhuma carga ativa. when only closed and expired loads exist", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    http.script("GET /loads", { status: 200, body: { loads: [EXPIRED, CLOSED] } });
    await openApp({ store, initialUrl: "/", width: 1280 });

    await waitFor(
      () => (text().includes("Nenhuma carga ativa.") ? true : null),
      "the empty notice",
    );
    expect(text()).not.toContain("Rua Vencida, 20");
    expect(text()).not.toContain("Rua Encerrada, 30");
  });
});

describe("AC-02.7 — going from Nova carga to a section leaves no form behind", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
  });

  it("AC-02.7 Histórico from /loads/new resets the stack to one (tabs) with nothing to go back to", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    http.script("GET /loads", { status: 200, body: { loads: [LOAD] } });
    await openApp({ store, initialUrl: "/loads/new", width: 1280 });
    await waitForHeading("Nova carga");

    const nav = await waitForNavigation();
    await click(requireElement(elementWithRoleAndText(nav, "link", "Histórico"), "Histórico link"));
    await waitForHeading("Histórico");
    await settle();

    expect(window.location.pathname).toBe("/history");
    expect(router.canDismiss()).toBe(false);
    expect(routeNamesInStack(latestNavigationState)).not.toContain("loads/new");
    expect(
      routeNamesInStack(latestNavigationState).filter((name) => name === "(tabs)"),
    ).toHaveLength(1);
    expect(formCount()).toBe(0);
  });
});

describe("AC-02.8 — header at /terms on the wide web", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
  });

  it("AC-02.8 a signed-in shipper at 1280 px sees the graphite AppBar header, not the light PageTitle", async () => {
    const { store } = storeFor(SHIPPER_SESSION);
    await openApp({ store, initialUrl: "/terms", width: 1280 });
    await waitForHeading("Termos de uso");
    await settle();

    const heading = headingWithText("Termos de uso");
    expect(nearestOpaqueBackground(heading)).toBe(rgbOf(colors.chrome));
  });
});

describe("AC-02.9 — endSession on the wide web", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
  });

  it("AC-02.9 a shipper at 1280 px on /history goes to the login with the notice and the top menu is gone", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    scriptForPath(http, "/history");
    await openApp({ store, initialUrl: "/history", width: 1280 });

    await waitForNavigation();
    await waitForHeading("Histórico");

    await act(async () => {
      await store.endSession("session_expired");
    });

    const alert = await waitFor(
      () => document.querySelector<HTMLElement>('[role="alert"]'),
      "the session notice",
    );
    expect(alert.textContent).toContain("Sua sessão terminou. Entre de novo.");
    await waitFor(() => (window.location.pathname === "/login" ? true : null), "the login path");
    await waitFor(() => (navigation() === null ? true : null), "the top menu to be gone");
    expect(tabs()).toHaveLength(0);
    expect(document.body.textContent ?? "").not.toContain(SHIPPER_SESSION.user.email);
  });
});

describe("AC-02.10 — keyboard focus in the shipper site", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
  });

  it("AC-02.10 at 1280 px every top-menu item is keyboard focusable", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    scriptForPath(http, "/");
    await openApp({ store, initialUrl: "/", width: 1280 });

    const nav = await waitForNavigation();
    const items = Array.from(nav.querySelectorAll<HTMLElement>('[role="link"], [role="button"]'));
    expect(items.map((item) => (item.textContent ?? "").trim())).toEqual([
      "Cargas",
      "Histórico",
      "Créditos",
      "Nova carga",
      "Conta",
    ]);
    expect(items.every(isKeyboardFocusable)).toBe(true);
  });

  it("AC-02.10 at 1280 px Enter on the focused Histórico link opens /history with Histórico current", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    http.script(
      "GET /loads",
      { status: 200, body: { loads: [] } },
      { status: 200, body: { loads: [LOAD] } },
    );
    await openApp({ store, initialUrl: "/", width: 1280 });

    const nav = await waitForNavigation();
    const historyLink = requireElement(
      elementWithRoleAndText(nav, "link", "Histórico"),
      "Histórico link",
    );
    await pressKey(historyLink, "Enter");
    await waitForHeading("Histórico");

    expect(window.location.pathname).toBe("/history");
    expect(currentLabels(await waitForNavigation())).toEqual(["Histórico"]);
  });

  it("AC-02.10 at 390 px every shipper tab is keyboard focusable", async () => {
    const { store, http } = storeFor(SHIPPER_SESSION);
    scriptForPath(http, "/");
    await openApp({ store, initialUrl: "/", width: 390 });

    await waitFor(() => (tabs().length === 3 ? true : null), "the three shipper tabs");
    expect(tabNames()).toEqual(["Início", "Cargas", "Conta"]);
    expect(tabs().every(isKeyboardFocusable)).toBe(true);
  });
});
