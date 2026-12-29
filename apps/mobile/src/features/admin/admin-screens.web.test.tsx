import {
  type AdminLoadDetailResponse,
  type AdminRole,
  type AdminUserDetailResponse,
  type AdminVerifyResponse,
  formatCents,
  type MoneyRequest,
} from "@rastreio/shared";
import { ExpoRoot } from "expo-router/build/ExpoRoot";
import { getMockContext } from "expo-router/build/testing-library/mock-config";
import { act } from "react";
import * as adminApi from "@/api/admin-api";
import { AppRoot } from "@/navigation/app-root";
import { click, mount } from "@/test/render-dom";
import { createTestStore } from "@/test/render-with-auth";
import { formatDateTime } from "./admin-format";
import { ADMIN_SESSION_KEY } from "./admin-session-format";

// Project `web` (jsdom): renders the real admin routes with react-native-web and reads the DOM.

jest.mock("@/api/admin-api", () => ({
  login: jest.fn(),
  verifyLogin: jest.fn(),
  logout: jest.fn(),
  searchUsers: jest.fn(),
  getUser: jest.fn(),
  getLoad: jest.fn(),
  loadPoints: jest.fn(),
  loadReceipt: jest.fn(),
  revealField: jest.fn(),
  banUser: jest.fn(),
  releaseCpf: jest.fn(),
  unbanDevice: jest.fn(),
  passwordReset: jest.fn(),
  fraudFlags: jest.fn(),
  cashReconciliations: jest.fn(),
  actions: jest.fn(),
  me: jest.fn(),
  moneyRequests: jest.fn(),
  createMoneyRequest: jest.fn(),
  approveMoneyRequest: jest.fn(),
  rejectMoneyRequest: jest.fn(),
  cancelMoneyRequest: jest.fn(),
  executeMoneyRequest: jest.fn(),
}));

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

const ADMIN_TOKEN = "A".repeat(43);
const CHALLENGE_ID = "1a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d";
const USER_ID = "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e";
const LOAD_ID = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
const ADMIN_EMAIL = "suporte@example.com";
const ADMIN_ID = "1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e";
const OTHER_ADMIN_ID = "2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f";
const CREATED_AT = "2026-12-18T12:00:00.000Z";
const PAID_AT = "2026-12-18T12:05:00.000Z";
const EXPIRES_AT = "2026-12-18T12:30:00.000Z";

function adminSession(role: AdminRole): AdminVerifyResponse {
  return { token: ADMIN_TOKEN, admin: { email: ADMIN_EMAIL, role } };
}

function userDetail(devices: AdminUserDetailResponse["devices"] = []): AdminUserDetailResponse {
  return {
    user: {
      id: USER_ID,
      role: "driver",
      name: "Maria Teste",
      email: "ed***@gm***.com",
      createdAt: CREATED_AT,
      deletedAt: null,
      bannedAt: null,
      banReason: null,
    },
    payout: {
      cpf: "***.456.789-**",
      pixKeyType: "email",
      pixKey: "ed***@gm***.com",
    },
    loads: [],
    wallet: null,
    credit: null,
    devices,
    fraudFlags: [],
  };
}

function loadDetail(
  pix: AdminLoadDetailResponse["pix"],
  loadOverrides: Partial<AdminLoadDetailResponse["load"]> = {},
  moneyOverrides: Partial<AdminLoadDetailResponse["moneyActions"]> = {},
): AdminLoadDetailResponse {
  return {
    load: {
      id: LOAD_ID,
      name: "Carga teste",
      status: "paid",
      outcome: null,
      createdAt: CREATED_AT,
      paidAt: PAID_AT,
      trackingStartedAt: null,
      closedAt: null,
      closedBy: null,
      priceCents: 1500,
      driverRewardCents: 1200,
      platformShareCents: 300,
      creditAppliedCents: 0,
      pickup: { address: "Rua A, 1", lat: -23.55, lng: -46.63 },
      dropoff: { address: "Rua B, 2", lat: -22.9, lng: -43.2 },
      ...loadOverrides,
    },
    shipper: { id: USER_ID, email: "ed***@gm***.com" },
    driver: null,
    timeline: [{ kind: "paid", at: PAID_AT }],
    pix,
    coverage: {
      coveragePercent: null,
      pointCount: 0,
      mockedCount: 0,
      firstRecordedAt: null,
      lastRecordedAt: null,
      distanceMeters: null,
      source: null,
    },
    addressEdits: [],
    receipt: null,
    fraudFlags: [],
    moneyActions: {
      rewardHoldOpen: false,
      refundablePayments: [],
      refundableCreditCents: 0,
      canCorrectOutcome: false,
      ...moneyOverrides,
    },
  };
}

function moneyRequest(overrides: Partial<MoneyRequest> = {}): MoneyRequest {
  return {
    id: "req-1",
    kind: "pix_refund",
    status: "pending",
    amountCents: 1600,
    target: { paymentEndToEndId: "E2EDUPLICADO" },
    reason: "Pagamento repetido",
    driverMessage: null,
    requestedBy: { id: OTHER_ADMIN_ID, emailMasked: "ou***@ex***.com" },
    decidedBy: null,
    createdAt: CREATED_AT,
    notBefore: null,
    decidedAt: null,
    failureCode: null,
    ...overrides,
  };
}

function queryButtonByText(root: ParentNode, label: string): HTMLElement | undefined {
  return Array.from(root.querySelectorAll<HTMLElement>('[role="button"]')).find(
    (element) => (element.textContent ?? "").trim() === label,
  );
}

function linkByText(root: ParentNode, label: string): HTMLAnchorElement | undefined {
  return Array.from(root.querySelectorAll<HTMLAnchorElement>("a")).find(
    (element) => (element.textContent ?? "").trim() === label,
  );
}

async function openAdmin(initialUrl: string): Promise<void> {
  process.env.EXPO_ROUTER_IMPORT_MODE = "sync";
  window.history.replaceState(null, "", initialUrl);
  const { store } = createTestStore();
  await store.hydrate();
  const context = getMockContext({
    appDir: "src/app",
    overrides: { _layout: () => <AppRoot store={store} /> },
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
    await settle();
  }
}

const text = (): string => document.body.textContent ?? "";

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

function buttonByText(root: ParentNode, label: string): HTMLElement {
  const match = Array.from(root.querySelectorAll<HTMLElement>('[role="button"]')).find(
    (element) => (element.textContent ?? "").trim() === label,
  );
  if (match === undefined) {
    throw new Error(`No button ${label}`);
  }
  return match;
}

function sectionByHeading(title: string): HTMLElement {
  const heading = Array.from(
    document.querySelectorAll<HTMLElement>('[role="heading"], [aria-level]'),
  ).find((element) => (element.textContent ?? "").trim() === title);
  const section = heading?.parentElement ?? null;
  if (section === null) {
    throw new Error(`No section ${title}`);
  }
  return section;
}

describe("AC-12.8 — Site do painel de suporte", () => {
  beforeAll(() => {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  });

  beforeEach(() => {
    jest.useRealTimers();
    window.sessionStorage.clear();
    window.localStorage.clear();
    jest.resetAllMocks();
    jest.mocked(adminApi.fraudFlags).mockResolvedValue({ ok: true, data: { flags: [] } });
    jest
      .mocked(adminApi.cashReconciliations)
      .mockResolvedValue({ ok: true, data: { reconciliations: [] } });
    jest.mocked(adminApi.actions).mockResolvedValue({ ok: true, data: { actions: [] } });
    jest.mocked(adminApi.logout).mockResolvedValue({ ok: true, data: undefined });
    jest.mocked(adminApi.getUser).mockResolvedValue({ ok: true, data: userDetail() });
  });

  it("AC-12.8 login em duas etapas chama a API e guarda o token no sessionStorage", async () => {
    jest.mocked(adminApi.login).mockResolvedValue({
      ok: true,
      data: { challengeId: CHALLENGE_ID },
    });
    jest.mocked(adminApi.verifyLogin).mockResolvedValue({
      ok: true,
      data: adminSession("superadmin"),
    });
    await openAdmin("/admin/login");

    await waitFor(() => (text().includes("Painel do suporte") ? true : null), "the login");
    await typeInto(fieldByLabel("E-mail"), ADMIN_EMAIL);
    await typeInto(fieldByLabel("Senha"), "senha-segura-123");
    await click(buttonByText(document, "Entrar"));

    await waitFor(
      () => (text().includes("Enviamos um código para o seu e-mail.") ? true : null),
      "the code step",
    );
    expect(adminApi.login).toHaveBeenCalledTimes(1);
    expect(jest.mocked(adminApi.login).mock.calls[0]?.[1]).toEqual({
      email: ADMIN_EMAIL,
      password: "senha-segura-123",
    });

    await typeInto(fieldByLabel("Código"), "123456");
    await click(buttonByText(document, "Entrar"));
    await waitFor(() => (window.location.pathname === "/admin" ? true : null), "the panel home");

    expect(adminApi.verifyLogin).toHaveBeenCalledTimes(1);
    expect(jest.mocked(adminApi.verifyLogin).mock.calls[0]?.[1]).toEqual({
      challengeId: CHALLENGE_ID,
      code: "123456",
    });
    const stored = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
    expect(stored).not.toBeNull();
    expect(JSON.parse(stored ?? "")).toEqual(adminSession("superadmin"));
    expect(window.localStorage.getItem(ADMIN_SESSION_KEY)).toBeNull();
  });

  it("AC-12.8 detalhe da conta mostra os dados mascarados e revelar pede motivo", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.revealField).mockResolvedValue({
      ok: true,
      data: { field: "email", value: "eduardo@example.com" },
    });
    await openAdmin(`/admin/users/${USER_ID}`);

    await waitFor(
      () => (text().includes("ed***@gm***.com") ? true : null),
      "the masked user detail",
    );
    expect(text()).toContain("***.456.789-**");
    expect(text()).toContain("Maria Teste");

    await click(buttonByText(document, "Revelar"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the reveal reason dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No reveal dialog");
    }
    expect(dialog.textContent).toContain("Motivo (fica registrado)");
    expect(adminApi.revealField).not.toHaveBeenCalled();

    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Cliente pediu por telefone");
    await click(buttonByText(dialog, "Revelar"));
    await waitFor(
      () => (text().includes("eduardo@example.com") ? true : null),
      "the revealed email",
    );
    expect(adminApi.revealField).toHaveBeenCalledWith(expect.anything(), ADMIN_TOKEN, USER_ID, {
      field: "email",
      reason: "Cliente pediu por telefone",
    });
  });

  it("AC-22.5 busca a conta pelo e-mail e chama a API no POST", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.searchUsers).mockResolvedValue({ ok: true, data: { users: [] } });
    await openAdmin("/admin");
    await waitFor(() => (text().includes("Buscar conta") ? true : null), "the account search");

    await typeInto(fieldByLabel("Buscar conta"), "maria@example.com");
    await click(buttonByText(document, "Buscar"));

    await waitFor(
      () => (jest.mocked(adminApi.searchUsers).mock.calls.length > 0 ? true : null),
      "the search request",
    );
    expect(adminApi.searchUsers).toHaveBeenCalledWith(
      expect.anything(),
      ADMIN_TOKEN,
      "maria@example.com",
    );
    expect(window.location.href).not.toContain("maria");
    expect(window.location.href).not.toContain("example.com");
  });

  it("AC-12.8 superadmin vê o botão Bloquear conta", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("ed***@gm***.com") ? true : null), "the user detail");
    expect(buttonByText(document, "Bloquear conta")).not.toBeNull();
  });

  it("AC-12.8 support não vê o botão Bloquear conta", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("ed***@gm***.com") ? true : null), "the user detail");
    const banButton = Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).find(
      (element) => (element.textContent ?? "").trim() === "Bloquear conta",
    );
    expect(banButton).toBeUndefined();
  });

  it("AC-12.8 conta já bloqueada não mostra o botão Bloquear conta", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    const detail = userDetail();
    jest.mocked(adminApi.getUser).mockResolvedValue({
      ok: true,
      data: { ...detail, user: { ...detail.user, bannedAt: CREATED_AT, banReason: "Fraude" } },
    });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("Fraude") ? true : null), "the banned user detail");
    const banButton = Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).find(
      (element) => (element.textContent ?? "").trim() === "Bloquear conta",
    );
    expect(banButton).toBeUndefined();
  });

  it("AC-12.8 bloquear conta exige motivo e chama a API", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.banUser).mockResolvedValue({
      ok: true,
      data: { bannedAt: CREATED_AT, banReason: "Fraude confirmada" },
    });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("ed***@gm***.com") ? true : null), "the user detail");

    await click(buttonByText(document, "Bloquear conta"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the ban dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No ban dialog");
    }
    expect(dialog.getAttribute("aria-label")).toBe("Bloquear conta");
    expect(dialog.textContent).toContain(
      "A pessoa sai na hora e não entra mais. Não dá para desfazer pelo painel.",
    );

    await click(buttonByText(dialog, "Bloquear conta"));
    await waitFor(() => (text().includes("Digite o motivo.") ? true : null), "the reason error");
    expect(adminApi.banUser).not.toHaveBeenCalled();

    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Fraude confirmada");
    await click(buttonByText(dialog, "Bloquear conta"));
    await waitFor(
      () => (jest.mocked(adminApi.banUser).mock.calls.length > 0 ? true : null),
      "the ban request",
    );
    expect(adminApi.banUser).toHaveBeenCalledWith(expect.anything(), ADMIN_TOKEN, USER_ID, {
      reason: "Fraude confirmada",
    });
    await waitFor(() => (text().includes("Conta bloqueada") ? true : null), "the ban confirmation");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe("AC-22.3 — Liberar CPF no painel", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(adminApi.getUser).mockResolvedValue({ ok: true, data: userDetail() });
  });

  it("AC-22.3 superadmin vê o botão Liberar CPF e a ação pede motivo", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.releaseCpf).mockResolvedValue({ ok: true, data: undefined });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("ed***@gm***.com") ? true : null), "the user detail");
    expect(text()).toContain("***.456.789-**");

    await click(buttonByText(document, "Liberar CPF"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the release CPF dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No release CPF dialog");
    }
    expect(dialog.getAttribute("aria-label")).toBe("Liberar CPF");

    await click(buttonByText(dialog, "Liberar CPF"));
    await waitFor(() => (text().includes("Digite o motivo.") ? true : null), "the reason error");
    expect(adminApi.releaseCpf).not.toHaveBeenCalled();

    await typeInto(fieldByLabel("Motivo (fica registrado)"), "CPF cadastrado por outra pessoa");
    await click(buttonByText(dialog, "Liberar CPF"));
    await waitFor(
      () => (jest.mocked(adminApi.releaseCpf).mock.calls.length > 0 ? true : null),
      "the release CPF request",
    );
    expect(adminApi.releaseCpf).toHaveBeenCalledWith(expect.anything(), ADMIN_TOKEN, USER_ID, {
      reason: "CPF cadastrado por outra pessoa",
    });
    await waitFor(() => (text().includes("CPF liberado") ? true : null), "the confirmation");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(text()).not.toContain("***.456.789-**");
    const button = Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).find(
      (element) => (element.textContent ?? "").trim() === "Liberar CPF",
    );
    expect(button).toBeUndefined();
  });

  it("AC-22.3 support não vê o botão Liberar CPF", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("ed***@gm***.com") ? true : null), "the user detail");
    const button = Array.from(document.querySelectorAll<HTMLElement>('[role="button"]')).find(
      (element) => (element.textContent ?? "").trim() === "Liberar CPF",
    );
    expect(button).toBeUndefined();
  });
});

describe("AC-17.6 — Aparelhos no painel", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(adminApi.getUser).mockResolvedValue({ ok: true, data: userDetail() });
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
  });

  it("AC-17.6 shows two devices with platform, versions, dates and Bloqueado on the banned one", async () => {
    jest.mocked(adminApi.getUser).mockResolvedValue({
      ok: true,
      data: userDetail([
        {
          installationIdShort: "2b3c4d5e",
          platform: "ios",
          osVersion: "17.4",
          appVersion: "1.2.3",
          firstSeenAt: CREATED_AT,
          lastSeenAt: CREATED_AT,
          banned: false,
        },
        {
          installationIdShort: "9f8e7d6c",
          platform: "android",
          osVersion: "14",
          appVersion: "1.2.4",
          firstSeenAt: CREATED_AT,
          lastSeenAt: CREATED_AT,
          banned: true,
        },
      ]),
    });
    await openAdmin(`/admin/users/${USER_ID}`);

    await waitFor(() => (text().includes("Aparelhos") ? true : null), "the devices section");
    expect(text()).toContain("2b3c4d5e");
    expect(text()).toContain("9f8e7d6c");
    expect(text()).toContain("iOS");
    expect(text()).toContain("Android");
    expect(text()).toContain("17.4");
    expect(text()).toContain("14");
    expect(text()).toContain("1.2.3");
    expect(text()).toContain("1.2.4");
    expect(text()).toContain("Primeira vez");
    expect(text()).toContain("Última vez");
    expect(text()).toContain("Bloqueado");
    expect(text()).not.toContain("Nenhum aparelho visto nos últimos 90 dias.");
  });

  it("AC-17.6 shows the empty text when the account has no devices", async () => {
    await openAdmin(`/admin/users/${USER_ID}`);

    await waitFor(() => (text().includes("Aparelhos") ? true : null), "the devices section");
    expect(text()).toContain("Nenhum aparelho visto nos últimos 90 dias.");
    expect(text()).not.toContain("Bloqueado");
  });

  it("AC-17.6 support does not see Desbloquear aparelho", async () => {
    const bannedDevice = {
      installationIdShort: "9f8e7d6c",
      platform: "android" as const,
      osVersion: "14",
      appVersion: "1.2.4",
      firstSeenAt: CREATED_AT,
      lastSeenAt: CREATED_AT,
      banned: true,
    };
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
    jest.mocked(adminApi.getUser).mockResolvedValue({
      ok: true,
      data: userDetail([bannedDevice]),
    });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("Bloqueado") ? true : null), "the banned device");
    const supportButton = Array.from(
      document.querySelectorAll<HTMLElement>('[role="button"]'),
    ).find((element) => (element.textContent ?? "").trim() === "Desbloquear aparelho");
    expect(supportButton).toBeUndefined();
  });

  it("AC-17.6 banning the account shows its devices as Bloqueado right away", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getUser).mockResolvedValue({
      ok: true,
      data: userDetail([
        {
          installationIdShort: "2b3c4d5e",
          platform: "android",
          osVersion: "15",
          appVersion: "1.0.0",
          firstSeenAt: CREATED_AT,
          lastSeenAt: CREATED_AT,
          banned: false,
        },
      ]),
    });
    jest.mocked(adminApi.banUser).mockResolvedValue({
      ok: true,
      data: { bannedAt: CREATED_AT, banReason: "Fraude confirmada" },
    });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("2b3c4d5e") ? true : null), "the device");
    expect(text()).not.toContain("Bloqueado");

    await click(buttonByText(document, "Bloquear conta"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the ban dialog",
    );
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Fraude confirmada");
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No ban dialog");
    }
    await click(buttonByText(dialog, "Bloquear conta"));

    await waitFor(() => (text().includes("Bloqueado") ? true : null), "the banned device");
    expect(buttonByText(document, "Desbloquear aparelho")).not.toBeNull();
  });

  it("AC-17.6 superadmin lifts a banned device with a reason", async () => {
    const bannedDevice = {
      installationIdShort: "9f8e7d6c",
      platform: "android" as const,
      osVersion: "14",
      appVersion: "1.2.4",
      firstSeenAt: CREATED_AT,
      lastSeenAt: CREATED_AT,
      banned: true,
    };
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getUser).mockResolvedValue({
      ok: true,
      data: userDetail([bannedDevice]),
    });
    jest.mocked(adminApi.unbanDevice).mockResolvedValue({
      ok: true,
      data: { liftedAt: CREATED_AT },
    });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("Bloqueado") ? true : null), "the banned device");

    await click(buttonByText(document, "Desbloquear aparelho"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the unban dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No unban dialog");
    }
    expect(dialog.getAttribute("aria-label")).toBe("Desbloquear aparelho");
    await click(buttonByText(dialog, "Desbloquear aparelho"));
    await waitFor(() => (text().includes("Digite o motivo.") ? true : null), "the reason error");
    expect(adminApi.unbanDevice).not.toHaveBeenCalled();

    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Engano confirmado");
    await click(buttonByText(dialog, "Desbloquear aparelho"));
    await waitFor(
      () => (jest.mocked(adminApi.unbanDevice).mock.calls.length > 0 ? true : null),
      "the unban request",
    );
    expect(adminApi.unbanDevice).toHaveBeenCalledWith(
      expect.anything(),
      ADMIN_TOKEN,
      USER_ID,
      "9f8e7d6c",
      { reason: "Engano confirmado" },
    );
    await waitFor(
      () => (text().includes("Aparelho desbloqueado") ? true : null),
      "the unban confirmation",
    );
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("AC-17.3 shows the masked e-mails of every account of a shared_device flag", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
    jest.mocked(adminApi.fraudFlags).mockResolvedValue({
      ok: true,
      data: {
        flags: [
          {
            id: "3c4d5e6f-7a8b-4c9d-8e0f-1a2b3c4d5e6f",
            kind: "shared_device",
            dedupeKey: "shared_device:hash:2026-12",
            loadId: null,
            userId: "4d5e6f7a-8b9c-4d0e-9f1a-2b3c4d5e6f7a",
            userEmail: "ed***@gm***.com",
            otherUserId: null,
            otherUserEmail: null,
            involvedEmails: ["ed***@gm***.com", "ma***@ex***.com", "jo***@ex***.com"],
            details: { accounts: 3, userIds: "a,b,c", installationIdShort: "9f8e7d6c" },
            createdAt: CREATED_AT,
          },
        ],
      },
    });
    await openAdmin("/admin");
    await waitFor(
      () => (text().includes("Mesmo aparelho em 3 contas") ? true : null),
      "the shared device flag",
    );
    expect(text()).toContain("ed***@gm***.com");
    expect(text()).toContain("ma***@ex***.com");
    expect(text()).toContain("jo***@ex***.com");
  });
});

describe("AC-25.3 — Seção Pix no detalhe da carga", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
  });

  it("AC-25.3 lists the charge, payments and reversals with the fixed texts, extra total and returned notice", async () => {
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail({
        charge: {
          status: "paid",
          provider: "fake",
          providerChargeId: "fake-charge-123",
          baseCents: 1500,
          feeCents: 100,
          totalCents: 1600,
          expiresAt: EXPIRES_AT,
          paidAt: PAID_AT,
          createdAt: CREATED_AT,
        },
        payments: [
          {
            endToEndId: "E2EAPPLIED",
            amountCents: 1600,
            disposition: "applied",
            paidAt: PAID_AT,
            createdAt: CREATED_AT,
          },
          {
            endToEndId: "E2ELATE",
            amountCents: 1600,
            disposition: "late",
            paidAt: PAID_AT,
            createdAt: CREATED_AT,
          },
          {
            endToEndId: "E2EDUP",
            amountCents: 1600,
            disposition: "duplicate",
            paidAt: PAID_AT,
            createdAt: CREATED_AT,
          },
          {
            endToEndId: "E2EMISMATCH",
            amountCents: 1500,
            disposition: "amount_mismatch",
            paidAt: null,
            createdAt: CREATED_AT,
          },
        ],
        reversals: [
          {
            endToEndId: "E2EMED",
            amountCents: 1600,
            reason: "med",
            origin: "webhook",
            createdAt: CREATED_AT,
          },
          {
            endToEndId: "E2EREFUND",
            amountCents: 1500,
            reason: "refund",
            origin: "support",
            createdAt: CREATED_AT,
          },
        ],
        returned: true,
        unreturnedExtraCents: 700,
        medAmbiguous: true,
      }),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Aplicado à carga") ? true : null), "the Pix section");
    const section = sectionByHeading("Pix");
    const pixText = section.textContent ?? "";
    const page = text();

    expect(pixText).toContain("fake-charge-123");
    expect(pixText).toContain(formatCents(1500));
    expect(pixText).toContain(formatCents(100));
    expect(pixText).toContain(formatCents(1600));
    expect(pixText).toContain("Aplicado à carga");
    expect(pixText).toContain("Chegou depois do prazo");
    expect(pixText).toContain("Pagamento repetido");
    expect(pixText).toContain("Valor diferente da cobrança");
    expect(pixText).toContain("MED (contestação no banco)");
    expect(pixText).toContain("Devolução");
    expect(pixText).toContain("Aviso do provedor");
    expect(pixText).toContain("Suporte");
    expect(pixText).toContain("E2EAPPLIED");
    expect(pixText).toContain("E2ELATE");
    expect(pixText).toContain("E2EDUP");
    expect(pixText).toContain("E2EMISMATCH");
    expect(pixText).toContain("E2EMED");
    expect(pixText).toContain("E2EREFUND");
    expect(pixText).toContain("Pix devolvido pelo banco");
    expect(pixText).toContain(`Recebido a mais sem devolução: ${formatCents(700)}`);
    expect(pixText).toContain(
      "Há MED nesta cobrança: confira no provedor qual pagamento voltou antes de devolver.",
    );

    expect(page.indexOf("Linha do tempo")).toBeLessThan(page.indexOf("Pix"));
    expect(page.indexOf("Pix")).toBeLessThan(page.indexOf("Cobertura"));
    expect(pixText.indexOf("Aplicado à carga")).toBeLessThan(
      pixText.indexOf("Chegou depois do prazo"),
    );
    expect(pixText.indexOf("Chegou depois do prazo")).toBeLessThan(
      pixText.indexOf("Pagamento repetido"),
    );
    expect(pixText.indexOf("Pagamento repetido")).toBeLessThan(
      pixText.indexOf("Valor diferente da cobrança"),
    );
    expect(pixText.indexOf("MED (contestação no banco)")).toBeLessThan(
      pixText.indexOf("Devolução"),
    );
  });

  it("AC-25.3 shows the credit-only text when credit covers the price and the retained text otherwise", async () => {
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(null, { creditAppliedCents: 1500, priceCents: 1500 }),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(
      () => (text().includes("Paga só com crédito, sem Pix.") ? true : null),
      "the credit-only Pix section",
    );
    expect(text()).not.toContain("Pix devolvido pelo banco");
    expect(text()).not.toContain("Recebido a mais sem devolução");
    expect(text()).not.toContain("Registros Pix não disponíveis.");
  });

  it("AC-25.3 shows unavailable Pix records for a paid load whose charge was purged", async () => {
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(null, { creditAppliedCents: 0, priceCents: 1500 }),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(
      () => (text().includes("Registros Pix não disponíveis.") ? true : null),
      "the purged-charge Pix section",
    );
    expect(text()).not.toContain("Paga só com crédito, sem Pix.");
    expect(text()).not.toContain("Sem cobrança Pix.");
  });

  it("AC-25.3 shows no charge for an unpaid load without a Pix charge", async () => {
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(null, { status: "awaiting_payment", paidAt: null }),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(
      () => (text().includes("Sem cobrança Pix.") ? true : null),
      "the unpaid Pix section",
    );
    expect(text()).not.toContain("Paga só com crédito, sem Pix.");
    expect(text()).not.toContain("Registros Pix não disponíveis.");
  });

  it("AC-25.3 shows a failed charge and hides the returned notice and extra total when not returned", async () => {
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail({
        charge: {
          status: "failed",
          provider: "fake",
          providerChargeId: null,
          baseCents: 1500,
          feeCents: 0,
          totalCents: 1500,
          expiresAt: EXPIRES_AT,
          paidAt: null,
          createdAt: CREATED_AT,
        },
        payments: [],
        reversals: [],
        returned: false,
        unreturnedExtraCents: 0,
        medAmbiguous: false,
      }),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Falhou") ? true : null), "the failed charge");
    expect(text()).not.toContain("Pix devolvido pelo banco");
    expect(text()).not.toContain("Recebido a mais sem devolução");
    expect(text()).not.toContain("Há MED nesta cobrança");
  });

  it("AC-25.3 shows the MED note even when no extra amount remains unreturned", async () => {
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail({
        charge: {
          status: "paid",
          provider: "fake",
          providerChargeId: "fake-charge-456",
          baseCents: 1500,
          feeCents: 0,
          totalCents: 1500,
          expiresAt: EXPIRES_AT,
          paidAt: PAID_AT,
          createdAt: CREATED_AT,
        },
        payments: [
          {
            endToEndId: "E2EAPPLIED",
            amountCents: 1500,
            disposition: "applied",
            paidAt: PAID_AT,
            createdAt: CREATED_AT,
          },
          {
            endToEndId: "E2EDUP",
            amountCents: 1500,
            disposition: "duplicate",
            paidAt: PAID_AT,
            createdAt: CREATED_AT,
          },
        ],
        reversals: [
          {
            endToEndId: "E2EMED",
            amountCents: 1500,
            reason: "med",
            origin: "webhook",
            createdAt: CREATED_AT,
          },
        ],
        returned: true,
        unreturnedExtraCents: 0,
        medAmbiguous: true,
      }),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Aplicado à carga") ? true : null), "the Pix section");
    const pixText = sectionByHeading("Pix").textContent ?? "";
    expect(pixText).not.toContain("Recebido a mais sem devolução");
    expect(pixText).toContain(
      "Há MED nesta cobrança: confira no provedor qual pagamento voltou antes de devolver.",
    );
  });
});

describe("AC-28.8 — Pedidos de dinheiro e ações no painel", () => {
  beforeEach(() => {
    jest.useRealTimers();
    window.sessionStorage.clear();
    window.localStorage.clear();
    jest.resetAllMocks();
    jest.mocked(adminApi.logout).mockResolvedValue({ ok: true, data: undefined });
    jest.mocked(adminApi.me).mockResolvedValue({
      ok: true,
      data: { id: ADMIN_ID, email: ADMIN_EMAIL, role: "superadmin" },
    });
    jest.mocked(adminApi.fraudFlags).mockResolvedValue({ ok: true, data: { flags: [] } });
    jest
      .mocked(adminApi.cashReconciliations)
      .mockResolvedValue({ ok: true, data: { reconciliations: [] } });
    jest.mocked(adminApi.actions).mockResolvedValue({ ok: true, data: { actions: [] } });
    jest.mocked(adminApi.getUser).mockResolvedValue({ ok: true, data: userDetail() });
  });

  it("AC-28.8 página lista os pedidos com tipo, valor, alvo, autor, motivo, data e estado", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    const requests: MoneyRequest[] = [
      moneyRequest({
        id: "req-1",
        kind: "reward_hold_decision",
        status: "pending",
        amountCents: 0,
        target: { loadId: LOAD_ID },
        reason: "Análise aberta",
      }),
      moneyRequest({
        id: "req-2",
        kind: "pix_refund",
        status: "executed",
        amountCents: 1600,
        target: { paymentEndToEndId: "E2EDUPLICADO" },
        reason: "Pix repetido",
      }),
      moneyRequest({
        id: "req-3",
        kind: "credit_refund",
        status: "rejected",
        amountCents: 1500,
        target: { loadId: LOAD_ID },
        reason: "Crédito da carga",
      }),
      moneyRequest({
        id: "req-4",
        kind: "reserve_payout",
        status: "cancelled",
        amountCents: 3000,
        target: { userId: USER_ID },
        reason: "Ajuda de custo",
      }),
      moneyRequest({
        id: "req-5",
        kind: "outcome_correction",
        status: "failed",
        amountCents: 700,
        target: { loadId: LOAD_ID },
        reason: "Entrega provada",
      }),
      moneyRequest({
        id: "req-6",
        kind: "pix_refund",
        status: "expired",
        amountCents: 1600,
        target: { paymentEndToEndId: "E2EVENCIDO" },
        reason: "Pedido antigo",
      }),
    ];
    jest.mocked(adminApi.moneyRequests).mockResolvedValue({
      ok: true,
      data: { requests, superadminCount: 2 },
    });
    await openAdmin("/admin/money-requests");
    await waitFor(
      () => (text().includes("Decidir análise do prêmio") ? true : null),
      "the money requests page",
    );

    const page = text();
    expect(page).toContain("Pedidos de dinheiro");
    for (const label of [
      "Decidir análise do prêmio",
      "Devolver Pix",
      "Devolver crédito por Pix",
      "Pagar do fundo de reserva",
      "Corrigir: entrega comprovada",
    ]) {
      expect(page).toContain(label);
    }
    for (const label of [
      "Aguardando aprovação",
      "Executado",
      "Recusado",
      "Cancelado",
      "Falhou no provedor",
      "Venceu",
    ]) {
      expect(page).toContain(label);
    }
    expect(page).toContain(formatCents(1600));
    expect(page).toContain(formatCents(1500));
    expect(page).toContain(formatCents(3000));
    expect(page).toContain(formatCents(700));
    expect(page).toContain("ou***@ex***.com");
    expect(page).toContain("Análise aberta");
    expect(page).toContain("Pix repetido");
    expect(page).toContain(formatDateTime(CREATED_AT));
    expect(page).toContain("***CADO");
    expect(page).not.toContain("E2EDUPLICADO");
    expect(page).toContain("***CIDO");
    expect(page).not.toContain("E2EVENCIDO");

    const hrefs = Array.from(document.querySelectorAll("a")).map(
      (link) => link.getAttribute("href") ?? "",
    );
    expect(hrefs).toContain(`/admin/loads/${LOAD_ID}`);
    expect(hrefs).toContain(`/admin/users/${USER_ID}`);
  });

  it("AC-28.8 autor não vê Aprovar nem Recusar e Executar só aparece depois do notBefore", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    const asAuthor = {
      requestedBy: { id: ADMIN_ID, emailMasked: "su***@ex***.com" },
      notBefore: "2020-12-18T12:00:00.000Z",
    };
    jest.mocked(adminApi.moneyRequests).mockResolvedValue({
      ok: true,
      data: { requests: [moneyRequest(asAuthor)], superadminCount: 2 },
    });
    await openAdmin("/admin/money-requests");
    await waitFor(() => (text().includes("Devolver Pix") ? true : null), "the request");

    expect(queryButtonByText(document, "Aprovar")).toBeUndefined();
    expect(queryButtonByText(document, "Recusar")).toBeUndefined();
    expect(queryButtonByText(document, "Cancelar")).not.toBeUndefined();
    expect(queryButtonByText(document, "Executar")).not.toBeUndefined();
  });

  it("AC-28.8 autor não vê Executar antes do notBefore e vê o aviso de superadmin único", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    const notBefore = "2099-12-18T12:00:00.000Z";
    jest.mocked(adminApi.moneyRequests).mockResolvedValue({
      ok: true,
      data: {
        requests: [
          moneyRequest({
            requestedBy: { id: ADMIN_ID, emailMasked: "su***@ex***.com" },
            notBefore,
          }),
        ],
        superadminCount: 1,
      },
    });
    await openAdmin("/admin/money-requests");
    await waitFor(() => (text().includes("Devolver Pix") ? true : null), "the request");

    expect(queryButtonByText(document, "Executar")).toBeUndefined();
    expect(queryButtonByText(document, "Cancelar")).not.toBeUndefined();
    expect(text()).toContain(
      `Só há um superadmin: o pedido pode ser executado por quem pediu depois de ${formatDateTime(notBefore)}.`,
    );
  });

  it("AC-28.8 outro superadmin vê Aprovar e Recusar, mas não Executar; Aprovar aceita motivo vazio e recarrega", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    const target = moneyRequest({
      requestedBy: { id: OTHER_ADMIN_ID, emailMasked: "ou***@ex***.com" },
    });
    const executed = { ...target, status: "executed" as const };
    jest
      .mocked(adminApi.moneyRequests)
      .mockResolvedValueOnce({
        ok: true,
        data: { requests: [target], superadminCount: 2 },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: { requests: [executed], superadminCount: 2 },
      });
    jest.mocked(adminApi.approveMoneyRequest).mockResolvedValue({ ok: true, data: executed });
    await openAdmin("/admin/money-requests");
    await waitFor(() => (text().includes("Devolver Pix") ? true : null), "the request");

    expect(queryButtonByText(document, "Aprovar")).not.toBeUndefined();
    expect(queryButtonByText(document, "Recusar")).not.toBeUndefined();
    expect(queryButtonByText(document, "Executar")).toBeUndefined();

    await click(buttonByText(document, "Aprovar"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the approve dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No approve dialog");
    }
    expect(dialog.getAttribute("aria-label")).toBe("Aprovar pedido");
    await click(buttonByText(dialog, "Aprovar"));
    await waitFor(
      () => (text().includes("Executado") ? true : null),
      "the refreshed executed state",
    );
    expect(adminApi.approveMoneyRequest).toHaveBeenCalledWith(
      expect.anything(),
      ADMIN_TOKEN,
      "req-1",
      {},
    );
    expect(adminApi.moneyRequests).toHaveBeenCalledTimes(2);
  });

  it("AC-28.8 Recusar exige motivo e mostra o texto do erro 409", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.moneyRequests).mockResolvedValue({
      ok: true,
      data: { requests: [moneyRequest()], superadminCount: 2 },
    });
    await openAdmin("/admin/money-requests");
    await waitFor(() => (text().includes("Devolver Pix") ? true : null), "the request");

    await click(buttonByText(document, "Recusar"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the reject dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No reject dialog");
    }
    await click(buttonByText(dialog, "Recusar"));
    await waitFor(() => (text().includes("Digite o motivo.") ? true : null), "the reason error");
    expect(adminApi.rejectMoneyRequest).not.toHaveBeenCalled();

    jest.mocked(adminApi.rejectMoneyRequest).mockResolvedValue({
      ok: false,
      error: {
        kind: "api",
        status: 409,
        error: { code: "money_request_not_pending" },
        retryAfterSeconds: null,
      },
    });
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Caso já resolvido");
    await click(buttonByText(dialog, "Recusar"));
    await waitFor(
      () => (text().includes("Este pedido já foi decidido.") ? true : null),
      "the 409 error text",
    );
  });

  const PIX_WITH_REFUNDS: NonNullable<AdminLoadDetailResponse["pix"]> = {
    charge: {
      status: "paid",
      provider: "fake",
      providerChargeId: "fake-charge-1",
      baseCents: 1500,
      feeCents: 0,
      totalCents: 1500,
      expiresAt: EXPIRES_AT,
      paidAt: PAID_AT,
      createdAt: CREATED_AT,
    },
    payments: [
      {
        endToEndId: "E2EAPPLIED",
        amountCents: 1500,
        disposition: "applied",
        paidAt: PAID_AT,
        createdAt: CREATED_AT,
      },
      {
        endToEndId: "E2EDUPLICADO",
        amountCents: 1500,
        disposition: "duplicate",
        paidAt: PAID_AT,
        createdAt: CREATED_AT,
      },
      {
        endToEndId: "E2EDEVOLVIDO",
        amountCents: 1500,
        disposition: "late",
        paidAt: PAID_AT,
        createdAt: CREATED_AT,
        refunded: true,
      },
    ],
    reversals: [],
    returned: false,
    unreturnedExtraCents: 1500,
    medAmbiguous: false,
  };

  const LOAD_MONEY_ACTIONS: AdminLoadDetailResponse["moneyActions"] = {
    rewardHoldOpen: true,
    refundablePayments: [{ endToEndId: "E2EDUPLICADO", amountCents: 1500 }],
    refundableCreditCents: 1500,
    canCorrectOutcome: true,
  };

  it("AC-28.8 detalhe da carga mostra os botões e Devolvido só para superadmin", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(PIX_WITH_REFUNDS, {}, LOAD_MONEY_ACTIONS),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Decidir análise") ? true : null), "the money actions");

    expect(buttonByText(document, "Decidir análise")).not.toBeNull();
    expect(buttonByText(document, "Devolver este Pix")).not.toBeNull();
    expect(buttonByText(document, "Devolver crédito por Pix")).not.toBeNull();
    expect(buttonByText(document, "Corrigir: entrega comprovada")).not.toBeNull();
    expect(text()).toContain("Devolvido");
    expect(text()).toContain(`Crédito a devolver por Pix: ${formatCents(1500)}`);
  });

  it("AC-28.8 detalhe da carga não mostra os botões para support", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(PIX_WITH_REFUNDS, {}, LOAD_MONEY_ACTIONS),
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Aplicado à carga") ? true : null), "the Pix section");

    expect(queryButtonByText(document, "Decidir análise")).toBeUndefined();
    expect(queryButtonByText(document, "Devolver este Pix")).toBeUndefined();
    expect(queryButtonByText(document, "Devolver crédito por Pix")).toBeUndefined();
    expect(queryButtonByText(document, "Corrigir: entrega comprovada")).toBeUndefined();
  });

  it("AC-28.8 diálogo de análise exige a mensagem ao motorista no Reter e cria o pedido", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(null, {}, { rewardHoldOpen: true }),
    });
    jest
      .mocked(adminApi.createMoneyRequest)
      .mockResolvedValue({ ok: true, data: moneyRequest({ kind: "reward_hold_decision" }) });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Decidir análise") ? true : null), "the action");

    await click(buttonByText(document, "Decidir análise"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the reward hold dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No reward hold dialog");
    }
    const reter = document.querySelector<HTMLElement>('[role="radio"][aria-label="Reter"]');
    if (reter === null) {
      throw new Error("No Reter choice");
    }
    await click(reter);
    await waitFor(
      () => (document.querySelector('[aria-label="Mensagem ao motorista"]') === null ? null : true),
      "the driver message field",
    );
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Prêmio retido por falta de prova");
    await click(buttonByText(dialog, "Pedir decisão"));
    await waitFor(
      () => (text().includes("Escreva a mensagem ao motorista.") ? true : null),
      "the driver message error",
    );
    expect(adminApi.createMoneyRequest).not.toHaveBeenCalled();

    await typeInto(fieldByLabel("Mensagem ao motorista"), "O canhoto não chegou a tempo.");
    await click(buttonByText(dialog, "Pedir decisão"));
    await waitFor(
      () => (jest.mocked(adminApi.createMoneyRequest).mock.calls.length > 0 ? true : null),
      "the money request",
    );
    expect(adminApi.createMoneyRequest).toHaveBeenCalledWith(expect.anything(), ADMIN_TOKEN, {
      kind: "reward_hold_decision",
      reason: "Prêmio retido por falta de prova",
      loadId: LOAD_ID,
      decision: "forfeit",
      driverMessage: "O canhoto não chegou a tempo.",
    });
    await waitFor(() => (text().includes("Pedido enviado") ? true : null), "the confirmation");
    const link = linkByText(document, "Pedidos de dinheiro");
    expect(link?.getAttribute("href")).toBe("/admin/money-requests");
    const section = sectionByHeading("Ações de dinheiro");
    expect(section.textContent).toContain("Pedido enviado");
    expect(section.textContent).toContain("O pedido aguarda aprovação.");
    expect(queryButtonByText(section, "Decidir análise")).toBeUndefined();
  });

  it("AC-28.8 Corrigir entrega comprovada mostra a confirmação na seção e esconde o botão", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(null, {}, { canCorrectOutcome: true }),
    });
    jest
      .mocked(adminApi.createMoneyRequest)
      .mockResolvedValue({ ok: true, data: moneyRequest({ kind: "outcome_correction" }) });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(
      () => (text().includes("Corrigir: entrega comprovada") ? true : null),
      "the action",
    );

    await click(buttonByText(document, "Corrigir: entrega comprovada"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the outcome correction dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No outcome correction dialog");
    }
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Canhoto confirma a entrega");
    await click(buttonByText(dialog, "Pedir correção"));
    await waitFor(() => (text().includes("Pedido enviado") ? true : null), "the confirmation");

    const section = sectionByHeading("Ações de dinheiro");
    expect(section.textContent).toContain("Pedido enviado");
    expect(queryButtonByText(section, "Corrigir: entrega comprovada")).toBeUndefined();
  });

  it("AC-28.8 Devolver este Pix bem-sucedido mostra a confirmação sob o pagamento e esconde o botão", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(
        PIX_WITH_REFUNDS,
        {},
        { refundablePayments: [{ endToEndId: "E2EDUPLICADO", amountCents: 1500 }] },
      ),
    });
    jest
      .mocked(adminApi.createMoneyRequest)
      .mockResolvedValue({ ok: true, data: moneyRequest({ kind: "pix_refund" }) });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Devolver este Pix") ? true : null), "the refund button");

    await click(buttonByText(document, "Devolver este Pix"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the refund dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No refund dialog");
    }
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Pix pago duas vezes");
    await click(buttonByText(dialog, "Pedir devolução"));
    await waitFor(() => (text().includes("Pedido enviado") ? true : null), "the confirmation");

    const section = sectionByHeading("Pix");
    const pixText = section.textContent ?? "";
    expect(queryButtonByText(section, "Devolver este Pix")).toBeUndefined();
    expect(pixText).toContain("Pedido enviado");
    expect(pixText.indexOf("Pagamento repetido")).toBeLessThan(pixText.indexOf("Pedido enviado"));
    expect(pixText.indexOf("Pedido enviado")).toBeLessThan(pixText.indexOf("Devolvido"));
  });

  it("AC-28.8 Devolver crédito por Pix mostra a confirmação no bloco e esconde o botão", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(PIX_WITH_REFUNDS, {}, { refundableCreditCents: 1500 }),
    });
    jest
      .mocked(adminApi.createMoneyRequest)
      .mockResolvedValue({ ok: true, data: moneyRequest({ kind: "credit_refund" }) });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(
      () => (text().includes("Devolver crédito por Pix") ? true : null),
      "the credit refund button",
    );

    await click(buttonByText(document, "Devolver crédito por Pix"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the credit refund dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No credit refund dialog");
    }
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Crédito não usado");
    await click(buttonByText(dialog, "Pedir devolução"));
    await waitFor(() => (text().includes("Pedido enviado") ? true : null), "the confirmation");

    const section = sectionByHeading("Pix");
    const pixText = section.textContent ?? "";
    expect(queryButtonByText(section, "Devolver crédito por Pix")).toBeUndefined();
    expect(pixText).toContain(`Crédito a devolver por Pix: ${formatCents(1500)}`);
    expect(pixText).toContain("Pedido enviado");
    expect(pixText.indexOf(`Crédito a devolver por Pix: ${formatCents(1500)}`)).toBeLessThan(
      pixText.indexOf("Pedido enviado"),
    );
  });

  it("AC-28.8 Devolver este Pix cria o pedido e mostra o erro 409 de duplicado", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest.mocked(adminApi.getLoad).mockResolvedValue({
      ok: true,
      data: loadDetail(
        PIX_WITH_REFUNDS,
        {},
        { refundablePayments: [{ endToEndId: "E2EDUPLICADO", amountCents: 1500 }] },
      ),
    });
    jest.mocked(adminApi.createMoneyRequest).mockResolvedValue({
      ok: false,
      error: {
        kind: "api",
        status: 409,
        error: { code: "money_request_duplicate" },
        retryAfterSeconds: null,
      },
    });
    await openAdmin(`/admin/loads/${LOAD_ID}`);
    await waitFor(() => (text().includes("Devolver este Pix") ? true : null), "the refund button");

    await click(buttonByText(document, "Devolver este Pix"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the refund dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No refund dialog");
    }
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Pix pago duas vezes");
    await click(buttonByText(dialog, "Pedir devolução"));
    await waitFor(
      () => (text().includes("Já existe um pedido aguardando para este caso.") ? true : null),
      "the duplicate error text",
    );
    expect(adminApi.createMoneyRequest).toHaveBeenCalledWith(expect.anything(), ADMIN_TOKEN, {
      kind: "pix_refund",
      reason: "Pix pago duas vezes",
      paymentEndToEndId: "E2EDUPLICADO",
    });
  });

  it("AC-28.8 detalhe da conta mostra Pagar do fundo de reserva e valida o valor", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    jest
      .mocked(adminApi.createMoneyRequest)
      .mockResolvedValue({ ok: true, data: moneyRequest({ kind: "reserve_payout" }) });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(
      () => (text().includes("Pagar do fundo de reserva") ? true : null),
      "the reserve payout button",
    );

    await click(buttonByText(document, "Pagar do fundo de reserva"));
    await waitFor(
      () => (document.querySelector('[role="dialog"]') === null ? null : true),
      "the reserve payout dialog",
    );
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog === null) {
      throw new Error("No reserve payout dialog");
    }
    await typeInto(fieldByLabel("Motivo (fica registrado)"), "Ajuda de custo");
    await typeInto(fieldByLabel("Valor (R$)"), "100,01");
    await click(buttonByText(dialog, "Pagar do fundo de reserva"));
    await waitFor(
      () => (text().includes(`O valor máximo é ${formatCents(10000)}.`) ? true : null),
      "the maximum amount error",
    );
    expect(adminApi.createMoneyRequest).not.toHaveBeenCalled();

    await typeInto(fieldByLabel("Valor (R$)"), "30,00");
    await click(buttonByText(dialog, "Pagar do fundo de reserva"));
    await waitFor(
      () => (jest.mocked(adminApi.createMoneyRequest).mock.calls.length > 0 ? true : null),
      "the payout request",
    );
    expect(adminApi.createMoneyRequest).toHaveBeenCalledWith(expect.anything(), ADMIN_TOKEN, {
      kind: "reserve_payout",
      reason: "Ajuda de custo",
      userId: USER_ID,
      amountCents: 3000,
    });
    await waitFor(() => (text().includes("Pedido enviado") ? true : null), "the confirmation");
    expect(linkByText(document, "Pedidos de dinheiro")?.getAttribute("href")).toBe(
      "/admin/money-requests",
    );
    expect(queryButtonByText(document, "Pagar do fundo de reserva")).toBeUndefined();
    const page = text();
    expect(page.indexOf("Maria Teste")).toBeLessThan(page.indexOf("Pedido enviado"));
    expect(page.indexOf("Pedido enviado")).toBeLessThan(page.indexOf("Aparelhos"));
  });

  it("AC-28.8 support não vê Pagar do fundo de reserva", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
    jest.mocked(adminApi.me).mockResolvedValue({
      ok: true,
      data: { id: ADMIN_ID, email: ADMIN_EMAIL, role: "support" },
    });
    await openAdmin(`/admin/users/${USER_ID}`);
    await waitFor(() => (text().includes("ed***@gm***.com") ? true : null), "the user detail");

    expect(queryButtonByText(document, "Pagar do fundo de reserva")).toBeUndefined();
  });

  it("AC-28.8 link Pedidos de dinheiro aparece no início só para superadmin", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("superadmin")));
    await openAdmin("/admin");
    await waitFor(() => (text().includes("Buscar conta") ? true : null), "the admin home");
    expect(linkByText(document, "Pedidos de dinheiro")?.getAttribute("href")).toBe(
      "/admin/money-requests",
    );
  });

  it("AC-28.8 support não vê o link Pedidos de dinheiro no início", async () => {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(adminSession("support")));
    await openAdmin("/admin");
    await waitFor(() => (text().includes("Buscar conta") ? true : null), "the admin home");
    expect(text()).not.toContain("Pedidos de dinheiro");
  });
});
