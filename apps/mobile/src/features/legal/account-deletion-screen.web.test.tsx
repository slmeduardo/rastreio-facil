import type { AuthResponse } from "@rastreio/shared";
import { ExpoRoot } from "expo-router/build/ExpoRoot";
import { getMockContext } from "expo-router/build/testing-library/mock-config";
import { act } from "react";
import { useWindowDimensions } from "react-native";
import type { SessionStore } from "@/features/auth/session-store";
import { AppRoot } from "@/navigation/app-root";
import { click, mount } from "@/test/render-dom";
import { createTestStore, DRIVER, DRIVER_SESSION, SHIPPER_SESSION } from "@/test/render-with-auth";
import { ACCOUNT_DELETION_TITLE } from "./account-deletion-screen";
import { ACCOUNT_DELETION_TEXT, TERMS_SECTIONS } from "./terms-content";

// Project `web` (jsdom): renders the real routes with react-native-web and reads the DOM.

jest.mock("react-native-web/dist/exports/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn(() => ({ width: 1280, height: 900, scale: 1, fontScale: 1 })),
}));

jest.mock("leaflet/dist/leaflet.css", () => ({}));

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} } },
}));

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

const LOGIN = "POST /auth/login";
const ME = "GET /auth/me";
const SIGNED_OUT_LABEL = "Entrar e excluir a conta";
const SIGNED_IN_LABEL = "Ir para a exclusão";
const DELETION_SECTION = "Excluir a conta e pedir seus dados";

function storeFor(session: AuthResponse) {
  const created = createTestStore({ session });
  const me = { status: 200, body: { user: session.user } };
  created.http.script(ME, me);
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
    await settle();
  }
}

const text = (): string => document.body.textContent ?? "";

function headingWithText(title: string): HTMLElement | null {
  return (
    Array.from(document.querySelectorAll<HTMLElement>('[role="heading"]')).find(
      (element) => (element.textContent ?? "").trim() === title,
    ) ?? null
  );
}

function linkWithText(label: string): HTMLElement {
  const match = Array.from(document.querySelectorAll<HTMLElement>('a, [role="link"]')).find(
    (element) => (element.textContent ?? "").trim() === label,
  );
  if (match === undefined) {
    throw new Error(`No link ${label}`);
  }
  return match;
}

function fieldByLabel(label: string): HTMLInputElement | HTMLTextAreaElement {
  const match = Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea"),
  ).find((element) => element.getAttribute("aria-label") === label);
  if (match === undefined) {
    throw new Error(`No field labelled ${label}`);
  }
  return match;
}

async function typeInto(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<void> {
  await act(async () => {
    const prototype =
      element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    setter?.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function buttonByText(label: string): HTMLElement {
  const match = Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).find(
    (element) => (element.textContent ?? "").trim() === label,
  );
  if (match === undefined) {
    throw new Error(`No button ${label}`);
  }
  return match;
}

function waitForPath(path: string): Promise<void> {
  return waitFor(() => (window.location.pathname === path ? true : null), `the path ${path}`).then(
    () => undefined,
  );
}

describe("AccountDeletionScreen on the web (part 19)", () => {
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

  it("AC-19.1 signed out, /account-deletion shows the title, steps, deletion text and the login button", async () => {
    const { store } = createTestStore();
    await openApp({ store, initialUrl: "/account-deletion" });

    await waitFor(() => headingWithText(ACCOUNT_DELETION_TITLE), "the page title");
    expect(headingWithText(ACCOUNT_DELETION_TITLE)).not.toBeNull();
    expect(text()).toContain("Conta → Excluir conta");
    expect(text()).toContain("No site");
    expect(text()).toContain(ACCOUNT_DELETION_TEXT.requirements);
    expect(text()).toContain(ACCOUNT_DELETION_TEXT.erased);
    expect(text()).toContain(ACCOUNT_DELETION_TEXT.kept);
    expect(text()).toContain(ACCOUNT_DELETION_TEXT.pix);
    expect(text()).toContain('Use "Esqueci a senha"');
    expect(text()).not.toContain(SIGNED_IN_LABEL);

    expect(headingWithText("O que é apagado")?.getAttribute("aria-level")).toBe("2");
    expect(headingWithText("O que fica")?.getAttribute("aria-level")).toBe("2");

    const link = linkWithText(SIGNED_OUT_LABEL);
    expect(link.getAttribute("href")).toBe("/login?next=delete-account");
    // LinkButton keeps the button look on the web (a style function was dropped by Link asChild).
    expect(getComputedStyle(link).backgroundColor).not.toMatch(
      /^(|transparent|rgba\(0, 0, 0, 0\))$/,
    );
    await click(link);
    await waitForPath("/login");
    expect(window.location.search).toBe("?next=delete-account");
    expect(fieldByLabel("E-mail")).not.toBeNull();
  });

  it("AC-19.2 signed out, login from the button lands on Excluir conta and Voltar goes to Início", async () => {
    const { store, http } = createTestStore();
    await openApp({ store, initialUrl: "/account-deletion" });
    await waitFor(() => headingWithText(ACCOUNT_DELETION_TITLE), "the page title");

    await click(linkWithText(SIGNED_OUT_LABEL));
    await waitForPath("/login");
    expect(window.location.search).toBe("?next=delete-account");
    expect(text()).toContain("Entre com o seu e-mail e senha.");

    http.script(LOGIN, { status: 200, body: DRIVER_SESSION });
    http.script("GET /driver/load", { status: 200, body: { load: null } });
    await typeInto(fieldByLabel("E-mail"), DRIVER.email);
    await typeInto(fieldByLabel("Senha"), "segredo-123");
    await click(buttonByText("Entrar"));

    await waitForPath("/delete-account");
    await waitFor(() => headingWithText("Excluir conta"), "the delete account title");
    expect(headingWithText("Excluir conta")).not.toBeNull();
    expect(store.getState().status).toBe("signedIn");

    const back = document.querySelector<HTMLElement>('[aria-label="Voltar"]');
    if (back === null) {
      throw new Error("No Voltar button");
    }
    await click(back);
    await waitForPath("/");
    await waitFor(() => headingWithText("Início"), "the home title");
    expect(headingWithText("Início")).not.toBeNull();
    expect(window.location.pathname).not.toBe("/account");
    expect(text()).toContain(`Você entrou como ${DRIVER.email}`);
  });

  it("AC-19.4 signed in, /account-deletion opens /delete-account directly", async () => {
    const { store } = storeFor(SHIPPER_SESSION);
    await openApp({ store, initialUrl: "/account-deletion" });

    await waitFor(() => headingWithText(ACCOUNT_DELETION_TITLE), "the page title");
    expect(text()).not.toContain(SIGNED_OUT_LABEL);
    const link = linkWithText(SIGNED_IN_LABEL);
    expect(link.getAttribute("href")).toBe("/delete-account");
    await click(link);
    await waitForPath("/delete-account");
    await waitFor(() => headingWithText("Excluir conta"), "the delete account title");
  });

  it("AC-19.5 the terms share the deletion constant, link to the page and the page shows the same text", async () => {
    const deletion = TERMS_SECTIONS.find((section) => section.title === DELETION_SECTION);
    if (deletion === undefined) {
      throw new Error("missing deletion section");
    }
    expect(deletion.paragraphs).toContain(
      [ACCOUNT_DELETION_TEXT.erased, ACCOUNT_DELETION_TEXT.kept, ACCOUNT_DELETION_TEXT.pix].join(
        " ",
      ),
    );

    const { store } = createTestStore();
    await openApp({ store, initialUrl: "/terms" });
    await waitFor(() => headingWithText("Termos de uso"), "the terms title");
    expect(text()).toContain(
      [ACCOUNT_DELETION_TEXT.erased, ACCOUNT_DELETION_TEXT.kept, ACCOUNT_DELETION_TEXT.pix].join(
        " ",
      ),
    );
    const link = linkWithText("Como excluir sua conta");
    expect(link.getAttribute("href")).toBe("/account-deletion");
    await click(link);
    await waitForPath("/account-deletion");
    await waitFor(() => headingWithText(ACCOUNT_DELETION_TITLE), "the deletion page title");
    expect(text()).toContain(ACCOUNT_DELETION_TEXT.erased);
    expect(text()).toContain(ACCOUNT_DELETION_TEXT.kept);
    expect(text()).toContain(ACCOUNT_DELETION_TEXT.pix);
  });
});
