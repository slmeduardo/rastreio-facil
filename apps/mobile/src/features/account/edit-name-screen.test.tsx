import type { AuthResponse, AuthUser } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import {
  createTestStore,
  DRIVER,
  DRIVER_AGAIN,
  DRIVER_NAMED,
  DRIVER_SESSION,
  flush,
  fromOutside,
  type Reply,
  renderWithAuth,
  SHIPPER,
  SHIPPER_NAMED,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";

const PATCH = "PATCH /auth/me";
const NEUTRAL = "Não foi possível concluir. Tente de novo.";
const EXPIRED = "Sua sessão terminou. Entre de novo.";

// Rules 2.6 and 13: nothing of the screen reaches a log, on success or on error.
const LOGS = ["log", "info", "warn", "error", "debug"] as const;
let logSpies: jest.SpyInstance[] = [];

beforeEach(() => {
  logSpies = LOGS.map((name) => jest.spyOn(console, name).mockImplementation(() => {}));
});

afterEach(() => {
  const logged = logSpies.flatMap((spy) => spy.mock.calls);
  for (const spy of logSpies) {
    spy.mockRestore();
  }
  expect(logged).toEqual([]);
});

/** /edit-name open, signed in; the hydrate's /auth/me stays unanswered (offline). */
async function openEdit(
  options: { session?: AuthResponse; tabs?: boolean; initialUrl?: string } = {},
) {
  const t = createTestStore({ session: options.session ?? DRIVER_SESSION, tabs: options.tabs });
  const result = await renderWithAuth(t.store, { initialUrl: options.initialUrl ?? "/edit-name" });
  return { ...t, result };
}

const field = () => screen.getByLabelText(/^(Seu primeiro nome|Nome da empresa)$/);
const saveButton = () => screen.getByRole("button", { name: /^(Salvar|Salvando…)$/ });

async function typeName(text: string) {
  await fireEvent.changeText(field(), text);
}

async function pressSave() {
  await fireEvent.press(saveButton());
  await flush();
}

describe("Alterar nome: the field by role (AC-03.3)", () => {
  it.each<[string, AuthResponse, string, string, string, string]>([
    [
      "driver with a name",
      { ...DRIVER_SESSION, user: DRIVER_NAMED },
      "Seu primeiro nome",
      "O embarcador da carga vê só este nome.",
      "Ricardo",
      "given-name",
    ],
    [
      "driver without a name",
      DRIVER_SESSION,
      "Seu primeiro nome",
      "O embarcador da carga vê só este nome.",
      "",
      "given-name",
    ],
    [
      "shipper with a name",
      { ...SHIPPER_SESSION, user: SHIPPER_NAMED },
      "Nome da empresa",
      "Aparece no topo do site e para o motorista da carga.",
      "Transportes Alvorada",
      "organization",
    ],
    [
      "shipper without a name",
      SHIPPER_SESSION,
      "Nome da empresa",
      "Aparece no topo do site e para o motorista da carga.",
      "",
      "organization",
    ],
  ])(
    "AC-03.3 %s: title, label, help, current value, autoCapitalize and autoComplete",
    async (_label, session, label, help, value, autoComplete) => {
      await openEdit({ session });
      expect(screen.getByRole("header", { name: "Alterar nome" })).toBeOnTheScreen();
      expect(screen.getByLabelText(label)).toHaveDisplayValue(value);
      expect(screen.getByText(help)).toBeOnTheScreen();
      expect(field().props.autoCapitalize).toBe("words");
      expect(field().props.autoComplete).toBe(autoComplete);
    },
  );
});

describe("Alterar nome: before sending (AC-03.3)", () => {
  it.each<[string, string, AuthResponse]>([
    ["driver", "Digite o seu primeiro nome.", DRIVER_SESSION],
    ["shipper", "Digite o nome da empresa.", SHIPPER_SESSION],
  ])("AC-03.3 %s: empty or only spaces → %s, no PATCH", async (_role, text, session) => {
    const t = await openEdit({ session });
    await pressSave();
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(t.http.callsTo(PATCH)).toHaveLength(0);

    await typeName("   ");
    await pressSave();
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(t.http.callsTo(PATCH)).toHaveLength(0);
  });
});

describe("Alterar nome: name length (AC-03.10)", () => {
  const TOO_LONG = "O nome pode ter até 60 caracteres.";

  it.each<[string, string, AuthResponse]>([
    ["driver", "Seu primeiro nome", DRIVER_SESSION],
    ["shipper", "Nome da empresa", SHIPPER_SESSION],
  ])(
    "AC-03.10 %s: 61 code points shows the limit text and sends no PATCH; no maxLength",
    async (_role, label, session) => {
      const t = await openEdit({ session });
      const input = () => screen.getByLabelText(label);
      expect(input().props.maxLength).toBeUndefined();
      await typeName("a".repeat(61));
      await pressSave();
      expect(screen.getByText(TOO_LONG)).toBeOnTheScreen();
      expect(input().props.accessibilityHint).toBe(TOO_LONG);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(t.http.callsTo(PATCH)).toHaveLength(0);
    },
  );
});

describe("Alterar nome: the PATCH (AC-03.3)", () => {
  it("AC-03.3 sends the normalized name with the session token, updates the session and returns to Conta", async () => {
    const t = await openEdit();
    const updated: AuthUser = { ...DRIVER, name: "José Silva" };
    t.http.script(PATCH, { status: 200, body: { user: updated } });

    await typeName("  Jose\u0301   Silva  ");
    await pressSave();

    const calls = t.http.callsTo(PATCH);
    expect(calls).toHaveLength(1);
    const sent = calls[0];
    expect(sent?.init.method).toBe("PATCH");
    expect(JSON.parse(sent?.init.body ?? "")).toEqual({ name: "José Silva" });
    expect(sent?.init.headers.Authorization).toBe(`Bearer ${DRIVER_SESSION.token}`);

    expect(t.store.getState()).toEqual({ status: "signedIn", user: updated });
    expect(t.store.getToken()).toBe(DRIVER_SESSION.token);
    expect(t.session.current()).toEqual({ token: DRIVER_SESSION.token, user: updated });
    expect(screen).toHavePathname("/account");
    expect(screen.getByText("Nome")).toBeOnTheScreen();
    expect(screen.getAllByText("José Silva").length).toBeGreaterThanOrEqual(1);
    expect(t.http.callsTo("POST /auth/login")).toHaveLength(0);
  });

  it("AC-03.3 the new name shows on Início and Minha conta without signing in again", async () => {
    const t = createTestStore({ session: { ...DRIVER_SESSION, user: DRIVER_NAMED } });
    await renderWithAuth(t.store, { initialUrl: "/" });
    // On the phone the driver's Início draws its own header (spec 05): the name is its title.
    expect(screen.getByRole("header", { name: "Olá, Ricardo" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();
    expect(screen).toHavePathname("/account");
    await fireEvent.press(screen.getByText("Nome"));
    await flush();
    expect(screen).toHavePathname("/edit-name");
    expect(screen.getByLabelText("Seu primeiro nome")).toHaveDisplayValue("Ricardo");

    const updated: AuthUser = { ...DRIVER_NAMED, name: "Ana Paula" };
    t.http.script(PATCH, { status: 200, body: { user: updated } });
    await typeName("Ana Paula");
    await pressSave();

    expect(screen).toHavePathname("/account");
    // One in the header subtitle, one in the Nome row.
    expect(screen.getAllByText("Ana Paula")).toHaveLength(2);
    await fireEvent.press(screen.getByRole("tab", { name: "Início" }));
    await flush();
    expect(screen).toHavePathname("/");
    expect(screen.getByRole("header", { name: "Olá, Ana Paula" })).toBeOnTheScreen();
    expect(screen.queryByText("Olá, Ricardo")).toBeNull();
    expect(t.http.callsTo("POST /auth/login")).toHaveLength(0);
    expect(t.store.getToken()).toBe(DRIVER_SESSION.token);
  });

  it("AC-03.3 two taps with the request held send once", async () => {
    const t = await openEdit();
    t.http.script(PATCH, "hold");
    await typeName("Ana Paula");
    await fireEvent.press(saveButton());
    await fireEvent.press(saveButton());
    await flush();
    expect(t.http.callsTo(PATCH)).toHaveLength(1);
  });

  it("AC-03.3 opened directly: Voltar leads to /account with the Conta tab selected", async () => {
    await openEdit();
    expect(screen).toHavePathname("/edit-name");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("header", { name: "Alterar nome" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen).toHavePathname("/account");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: "Conta", selected: true })).toBeOnTheScreen();
  });
});

describe("Alterar nome: errors (AC-03.3)", () => {
  it.each<[string, string, AuthResponse]>([
    ["driver", "Digite o seu primeiro nome.", DRIVER_SESSION],
    ["shipper", "Digite o nome da empresa.", SHIPPER_SESSION],
  ])(
    "AC-03.3 400 invalid_body (%s) → %s under the field, no general alert",
    async (_role, text, session) => {
      const t = await openEdit({ session });
      t.http.script(PATCH, { status: 400, body: { code: "invalid_body", fields: ["name"] } });
      await typeName("Ana Paula");
      await pressSave();
      expect(screen.getByText(text)).toBeOnTheScreen();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(field()).toHaveDisplayValue("Ana Paula");
      expect(t.http.callsTo(PATCH)).toHaveLength(1);
    },
  );

  it.each<[string, Reply, string]>([
    [
      "429 with Retry-After 720",
      {
        status: 429,
        body: { code: "too_many_attempts" },
        headers: { "Retry-After": "720" },
      },
      "Muitas tentativas. Tente de novo em 12 minutos.",
    ],
    [
      "503 with Retry-After 2",
      {
        status: 503,
        body: { code: "service_unavailable" },
        headers: { "Retry-After": "2" },
      },
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    ],
    [
      "no network",
      "network",
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    ],
  ])("AC-03.3 %s → the default text, still on the screen", async (_name, reply, text) => {
    const t = await openEdit();
    t.http.script(PATCH, reply);
    await typeName("Ana Paula");
    await pressSave();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen).toHavePathname("/edit-name");
    expect(t.store.getState().status).toBe("signedIn");
    expect(t.http.callsTo(PATCH)).toHaveLength(1);
  });
});

describe("Alterar nome: the 401 contract (plans 0015 and 0017)", () => {
  it("AC-03.3 no newer session: the neutral text first, never the session text; then the login", async () => {
    const t = await openEdit();
    const read = t.session.holdNextRead();
    t.http.script(PATCH, { status: 401, body: { code: "unauthorized" } });
    await typeName("Ana Paula");
    await pressSave();
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.queryByText(/Sua sessão terminou/)).toBeNull();
    expect(t.store.getState().status).toBe("signedIn");
    await act(async () => read.open());
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
  });

  it("AC-03.3 another tab stored a new token of A: adopted, still here with the neutral text", async () => {
    const t = await openEdit({ tabs: true });
    t.session.otherTab.write(DRIVER_AGAIN, { notify: false });
    t.http.script(PATCH, { status: 401, body: { code: "unauthorized" } });
    await typeName("Ana Paula");
    await pressSave();
    await flush(); // the adoption of the newer session ends
    expect(t.store.getToken()).toBe(DRIVER_AGAIN.token);
    expect(t.store.getState().status).toBe("signedIn");
    expect(screen).toHavePathname("/edit-name");
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.queryByText(/Sua sessão terminou/)).toBeNull();
  });

  it("AC-03.3 another tab stored a new token of A during the request: the neutral text, not a network error", async () => {
    const t = await openEdit({ tabs: true });
    t.http.script(PATCH, "hold");
    await typeName("Ana Paula");
    await fireEvent.press(saveButton());
    await flush();
    const held = t.http.callsTo(PATCH)[0];
    if (held === undefined) throw new Error("no PATCH");

    await fromOutside(async () => t.session.otherTab.write(DRIVER_AGAIN));
    expect(held.init.signal.aborted).toBe(true);
    await act(async () =>
      held.answer({ status: 200, body: { user: { ...DRIVER, name: "Ana Paula" } } }),
    );
    await flush();

    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.queryByText(/Não foi possível falar com o servidor/)).toBeNull();
    expect(screen).toHavePathname("/edit-name");
    expect(t.store.getToken()).toBe(DRIVER_AGAIN.token);
    expect(t.store.getState()).toEqual({ status: "signedIn", user: DRIVER });
    expect(t.session.current()).toEqual(DRIVER_AGAIN);
  });

  it("AC-03.3 another account adopted during the request: B's /, nothing of A drawn or stored", async () => {
    const t = await openEdit({ tabs: true });
    t.http.script(PATCH, "hold");
    await typeName("Novo Nome");
    await fireEvent.press(saveButton());
    await flush();
    const held = t.http.callsTo(PATCH)[0];
    if (held === undefined) throw new Error("no PATCH");

    await fromOutside(async () => t.session.otherTab.write(SHIPPER_SESSION));

    expect(held.init.signal.aborted).toBe(true);
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();

    await act(async () =>
      held.answer({ status: 200, body: { user: { ...DRIVER, name: "Novo Nome" } } }),
    );
    await flush();
    expect(screen).toHavePathname("/");
    expect(t.store.getState()).toEqual({ status: "signedIn", user: SHIPPER });
    expect(t.session.current()?.user).toEqual(SHIPPER);
    expect(screen.queryByText("Novo Nome")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(t.http.callsTo(PATCH).map((call) => call.init.headers.Authorization)).toEqual([
      `Bearer ${DRIVER_SESSION.token}`,
    ]);
  });
});

describe("Alterar nome: privacy (rules 2.6 and 13)", () => {
  it("AC-03.3 the name is in no route nor navigation state, on error and on success", async () => {
    const SECRET = "Zuleica";
    const t = await openEdit();
    t.http.script(
      PATCH,
      { status: 400, body: { code: "invalid_body", fields: ["name"] } },
      { status: 200, body: { user: { ...DRIVER, name: SECRET } } },
    );
    await typeName(SECRET);
    expect(t.result.getPathnameWithParams()).toBe("/edit-name");
    expect(t.result.getSearchParams()).toEqual({});
    expect(JSON.stringify(t.result.getRouterState())).not.toContain(SECRET);

    await pressSave();
    expect(t.result.getPathnameWithParams()).toBe("/edit-name");
    expect(t.result.getSearchParams()).toEqual({});
    expect(JSON.stringify(t.result.getRouterState())).not.toContain(SECRET);

    await pressSave();
    expect(t.result.getPathnameWithParams()).toBe("/account");
    expect(t.result.getSearchParams()).toEqual({});
    expect(JSON.stringify(t.result.getRouterState())).not.toContain(SECRET);
  });
});
