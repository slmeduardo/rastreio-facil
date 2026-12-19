import type { AccountExport, AuthResponse, AuthUser } from "@rastreio/shared";
import { act, within } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { AccessibilityInfo } from "react-native";
import { captureAppState } from "@/test/app-state";
import {
  advance,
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
import { verificationSentMessage } from "./email-verification-section";
import { saveAccountExport } from "./export-data";

jest.mock("./export-data", () => ({
  saveAccountExport: jest.fn(async () => {}),
}));

const REQUEST = "POST /auth/email-verification/request";
const ME = "GET /auth/me";
const NOTIFICATIONS = "PATCH /auth/account/notifications";
const EXPORT = "GET /auth/account/export";
const NOTIFICATIONS_LABEL = "Avisos por e-mail";
const NOTIFICATIONS_CAPTION =
  "Motorista vinculado, rastreio, chegada e prêmio. Os e-mails de segurança chegam sempre.";
const EXPORT_LIMIT_MESSAGE = "Você já baixou seus dados várias vezes. Tente de novo em uma hora.";
const EXPORT_CAPTION = "Um arquivo com tudo o que guardamos sobre você.";

function exportFor(session: AuthResponse): AccountExport {
  const base = {
    exportedAt: "2026-12-18T15:00:00.000Z",
    account: {
      id: session.user.id,
      role: session.user.role,
      name: session.user.name,
      email: session.user.email,
      createdAt: "2026-12-01T12:00:00.000Z",
      emailVerifiedAt: session.user.emailVerified ? "2026-12-02T12:00:00.000Z" : null,
      notifyByEmail: session.user.notifyByEmail,
    },
    consents: [{ kind: "terms" as const, version: "draft", at: "2026-12-01T12:00:00.000Z" }],
    loads: [],
    devices: [],
  };
  return session.user.role === "driver"
    ? { ...base, wallet: { entries: [], withdrawals: [] } }
    : { ...base, payments: [], credits: [] };
}
const ACCEPTED: Reply = { status: 202 };
const PENDING = "Pendente";
const VERIFIED = "Confirmado";
const NEUTRAL = "Não foi possível concluir. Tente de novo.";
const SENT_WAITING = verificationSentMessage(DRIVER.email, true);
const SENT_AGAIN = verificationSentMessage(DRIVER.email, false);
const VERIFIED_DRIVER: AuthUser = { ...DRIVER, emailVerified: true };

// Rules 2.6 and 13: nothing of the screen reaches a log.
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

type T = ReturnType<typeof createTestStore>;

/** Answers the last `GET /auth/me` sent (the hydrate's stays unanswered, as if offline). */
async function answerMe(t: T, user: AuthUser) {
  const call = t.http.callsTo(ME).at(-1);
  if (call === undefined) throw new Error("no /auth/me");
  await act(async () => call.answer({ status: 200, body: { user } }));
  await flush();
}

/** Minha conta open (directly or from `initialUrl`), its focus re-read answered with no change. */
async function openAccount(
  options: { session?: AuthResponse; tabs?: boolean; initialUrl?: string } = {},
) {
  const appState = captureAppState();
  const session = options.session ?? DRIVER_SESSION;
  const t = createTestStore({ session, tabs: options.tabs });
  const initialUrl = options.initialUrl ?? "/account";
  const result = await renderWithAuth(t.store, { initialUrl });
  if (initialUrl === "/account") {
    await answerMe(t, session.user);
  }
  return { ...t, result, appState };
}

const button = () =>
  screen.getByRole("button", { name: /^(Enviar link de confirmação|Enviar de novo|Enviando…)$/ });

async function press() {
  await fireEvent.press(button());
  await flush();
}

async function back() {
  await act(async () => {
    router.back();
  });
  await flush();
}

describe("Minha conta: content (rules 3, 4.5 and 13)", () => {
  it.each<[string, AuthResponse, string, string | null, boolean]>([
    ["driver, not confirmed", DRIVER_SESSION, "Motorista", PENDING, true],
    [
      "driver, confirmed",
      { ...DRIVER_SESSION, user: VERIFIED_DRIVER },
      "Motorista",
      VERIFIED,
      false,
    ],
    ["shipper", SHIPPER_SESSION, "Embarcador", null, false],
  ])("%s", async (_name, session, role, status, hasButton) => {
    await openAccount({ session });
    expect(screen.getByText("Nome")).toBeOnTheScreen();
    expect(screen.getByText("Adicionar nome")).toBeOnTheScreen();
    expect(screen.getByText("E-mail")).toBeOnTheScreen();
    const emailRow = screen.getByText("E-mail").parent;
    if (emailRow === null) throw new Error("no E-mail row");
    expect(within(emailRow).getByText(session.user.email)).toBeOnTheScreen();
    expect(screen.getByText("Tipo de conta")).toBeOnTheScreen();
    expect(screen.getByText(role)).toBeOnTheScreen();
    if (status === null) {
      expect(screen.queryByText("Confirmação do e-mail")).toBeNull();
      expect(screen.queryByText(PENDING)).toBeNull();
      expect(screen.queryByText(VERIFIED)).toBeNull();
    } else {
      expect(screen.getByText("Confirmação do e-mail")).toBeOnTheScreen();
      expect(screen.getByText(status)).toBeOnTheScreen();
    }
    expect(screen.queryAllByRole("button", { name: "Enviar link de confirmação" })).toHaveLength(
      hasButton ? 1 : 0,
    );
    expect(screen.getByText("Termos de uso e privacidade")).toBeOnTheScreen();
    expect(screen.getByText("Sair da conta")).toBeOnTheScreen();
    expect(screen.getByText("Excluir conta")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Termos de uso e privacidade"));
    await flush();
    expect(screen).toHavePathname("/terms");
  });

  it.each<[string, AuthResponse]>([
    ["driver", DRIVER_SESSION],
    ["shipper", SHIPPER_SESSION],
  ])(
    "Excluir conta (plan 0018), %s: opens /delete-account; back → /account",
    async (_name, session) => {
      await openAccount({ session });
      await fireEvent.press(screen.getByText("Excluir conta"));
      await flush();
      expect(screen).toHavePathname("/delete-account");
      expect(screen.getByRole("button", { name: "Excluir conta" })).toBeOnTheScreen();
      await back();
      expect(screen).toHavePathname("/account");
    },
  );

  it("opened directly: the home below (anchor), and back goes to /", async () => {
    await openAccount();
    expect(router.canGoBack()).toBe(true);
    await back();
    expect(screen).toHavePathname("/");
  });

  it("privacy: the email is in no route nor navigation state", async () => {
    const { result } = await openAccount();
    expect(screen).toHaveSearchParams({});
    expect(JSON.stringify(result.getRouterState())).not.toContain(DRIVER.email);
  });
});

describe("Minha conta: the name and the header (AC-03.2 and AC-03.3)", () => {
  it.each<[string, AuthResponse, string]>([
    ["driver", { ...DRIVER_SESSION, user: DRIVER_NAMED }, "Ricardo"],
    ["shipper", { ...SHIPPER_SESSION, user: SHIPPER_NAMED }, "Transportes Alvorada"],
  ])(
    "AC-03.2 %s with a name: the header subtitle and the Nome row show it",
    async (_role, session, name) => {
      await openAccount({ session });
      expect(screen.getByText("Nome")).toBeOnTheScreen();
      // One in the header subtitle, one in the Nome row.
      expect(screen.getAllByText(name)).toHaveLength(2);
      expect(screen.queryByText("Adicionar nome")).toBeNull();
    },
  );

  it.each<[string, AuthResponse, string]>([
    ["driver", DRIVER_SESSION, DRIVER.email],
    ["shipper", SHIPPER_SESSION, SHIPPER.email],
  ])(
    "AC-03.2 %s without a name: header subtitle is the email, the Nome row says Adicionar nome",
    async (_role, session, email) => {
      await openAccount({ session });
      expect(screen.getByText("Adicionar nome")).toBeOnTheScreen();
      // One in the header subtitle, one in the E-mail row.
      expect(screen.getAllByText(email)).toHaveLength(2);
    },
  );

  it.each<[string, AuthResponse, string]>([
    ["driver with a name", { ...DRIVER_SESSION, user: DRIVER_NAMED }, "Nome"],
    ["driver without a name", DRIVER_SESSION, "Adicionar nome"],
    ["shipper with a name", { ...SHIPPER_SESSION, user: SHIPPER_NAMED }, "Nome"],
    ["shipper without a name", SHIPPER_SESSION, "Adicionar nome"],
  ])("AC-03.3 %s: the Nome row opens /edit-name", async (_label, session, target) => {
    await openAccount({ session });
    await fireEvent.press(screen.getByText(target));
    await flush();
    expect(screen).toHavePathname("/edit-name");
  });

  it.each<[string, AuthResponse, string]>([
    [
      "driver with a name",
      { ...DRIVER_SESSION, user: DRIVER_NAMED },
      "Nome, Ricardo. Alterar nome",
    ],
    ["driver without a name", DRIVER_SESSION, "Nome. Adicionar nome"],
    [
      "shipper with a name",
      { ...SHIPPER_SESSION, user: SHIPPER_NAMED },
      "Nome, Transportes Alvorada. Alterar nome",
    ],
    ["shipper without a name", SHIPPER_SESSION, "Nome. Adicionar nome"],
  ])("AC-03.10 %s: the Nome row is a link labelled %s", async (_label, session, label) => {
    await openAccount({ session });
    expect(screen.getByRole("link", { name: label })).toBeOnTheScreen();
  });
});

describe("Minha conta: the re-read (rule 3)", () => {
  it("on focus: one /auth/me more; its answer confirmed → E-mail confirmado., no button", async () => {
    const t = await openAccount({ initialUrl: "/" });
    const n = t.http.callsTo(ME).length;
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();
    expect(screen).toHavePathname("/account");
    expect(t.http.callsTo(ME)).toHaveLength(n + 1);
    await answerMe(t, VERIFIED_DRIVER);
    expect(screen.getByText(VERIFIED)).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Enviar link de confirmação" })).toBeNull();
    expect(screen.queryByText(PENDING)).toBeNull();
  });

  it("back from /terms is a focus too: one /auth/me more", async () => {
    const t = await openAccount();
    const n = t.http.callsTo(ME).length;
    await fromOutside(async () => router.push("/terms"));
    expect(t.http.callsTo(ME)).toHaveLength(n);
    await back();
    expect(screen).toHavePathname("/account");
    expect(t.http.callsTo(ME)).toHaveLength(n + 1);
  });

  it("back to the foreground: active → one more, answered confirmed; background → none", async () => {
    const t = await openAccount();
    const n = t.http.callsTo(ME).length;
    t.appState.emit("background");
    t.appState.emit("inactive");
    await flush();
    expect(t.http.callsTo(ME)).toHaveLength(n);
    t.appState.emit("active");
    await flush();
    expect(t.http.callsTo(ME)).toHaveLength(n + 1);
    await answerMe(t, VERIFIED_DRIVER);
    expect(screen.getByText(VERIFIED)).toBeOnTheScreen();
  });

  it("another tab confirmed (same token, new user; plan 0013) → E-mail confirmado.", async () => {
    const t = await openAccount({ tabs: true });
    await fromOutside(async () =>
      t.session.otherTab.write({ token: DRIVER_SESSION.token, user: VERIFIED_DRIVER }),
    );
    expect(screen.getByText(VERIFIED)).toBeOnTheScreen();
  });
});

describe("Minha conta: the 202 (rules 3 and 11)", () => {
  it("one POST without a body and with A's token; the notice; a minute before sending again", async () => {
    const t = await openAccount();
    t.http.script(REQUEST, ACCEPTED);
    await press();
    const [sent, ...others] = t.http.callsTo(REQUEST);
    expect(others).toEqual([]);
    expect(sent?.init.body).toBeUndefined();
    expect(sent?.init.headers.Authorization).toBe(`Bearer ${DRIVER_SESSION.token}`);
    expect(screen.getByRole("alert")).toHaveTextContent(SENT_WAITING);
    expect(SENT_WAITING).toContain("em 1 minuto.");
    expect(button()).toHaveTextContent("Enviar de novo");
    expect(button()).toBeDisabled();
    await advance(59_000);
    expect(button()).toBeDisabled();
    await advance(1_000);
    expect(button()).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(SENT_AGAIN);
  });

  it("the second send is announced again (the text changes)", async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => {});
    announce.mockClear(); // the jest-expo mock keeps the calls of the tests above
    try {
      const t = await openAccount();
      t.http.script(REQUEST, ACCEPTED, ACCEPTED);
      await press();
      await advance(60_000);
      await press();
      expect(t.http.callsTo(REQUEST)).toHaveLength(2);
      expect(announce).toHaveBeenCalledTimes(3);
      expect(announce).toHaveBeenNthCalledWith(1, SENT_WAITING);
      expect(announce).toHaveBeenNthCalledWith(2, SENT_AGAIN);
      expect(announce).toHaveBeenNthCalledWith(3, SENT_WAITING);
    } finally {
      announce.mockRestore();
    }
  });

  it("an account already confirmed: the re-read after the 202 shows E-mail confirmado., no notice", async () => {
    const t = await openAccount();
    const n = t.http.callsTo(ME).length;
    t.http.script(REQUEST, ACCEPTED);
    await press();
    expect(t.http.callsTo(ME)).toHaveLength(n + 1);
    await answerMe(t, VERIFIED_DRIVER);
    expect(screen.getByText(VERIFIED)).toBeOnTheScreen();
    expect(screen.queryByText(/^Enviamos um link/)).toBeNull();
  });

  it("the wait survives /terms on top, and ends when the screen is left", async () => {
    const t = await openAccount({ initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();
    await answerMe(t, DRIVER);
    t.http.script(REQUEST, ACCEPTED);
    await press();
    await answerMe(t, DRIVER); // the re-read after the 202
    await fromOutside(async () => router.push("/terms"));
    await back();
    await answerMe(t, DRIVER); // the focus re-read
    expect(button()).toBeDisabled();
    // Tabs stay mounted when switching; unmounting the signed-in area clears the wait.
    await t.result.unmount();
    await renderWithAuth(t.store, { initialUrl: "/account" });
    expect(button()).toHaveTextContent("Enviar link de confirmação");
    expect(button()).toBeEnabled();
  });

  it("verificationSentMessage (literals, with the button name of /verify-email)", () => {
    expect(verificationSentMessage("ana@example.com", true)).toBe(
      "Enviamos um link para ana@example.com. Abra o link e toque em 'Confirmar e-mail'. Confira também a caixa de spam. Você pode pedir de novo em 1 minuto.",
    );
    expect(verificationSentMessage("ana@example.com", false)).toBe(
      "Enviamos um link para ana@example.com. Abra o link e toque em 'Confirmar e-mail'. Confira também a caixa de spam. Não chegou? Você pode pedir de novo.",
    );
  });
});

describe("Minha conta: errors (rule 11)", () => {
  it("429 with Retry-After 720: the wait, off, one POST; after the wait, on and the text gone", async () => {
    const t = await openAccount();
    t.http.script(REQUEST, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "720" },
    });
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Muitas tentativas. Tente de novo em 12 minutos.",
    );
    expect(button()).toBeDisabled();
    await fireEvent.press(button());
    await flush();
    expect(t.http.callsTo(REQUEST)).toHaveLength(1);
    await advance(720_000);
    expect(button()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each<[string, Reply, string]>([
    [
      "503 with Retry-After 2",
      { status: 503, body: { code: "service_unavailable" }, headers: { "Retry-After": "2" } },
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    ],
    [
      "no network",
      "network",
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    ],
    [
      "403",
      { status: 403, body: { code: "forbidden" } },
      "Esta ação não está disponível para o seu tipo de conta.",
    ],
  ])("%s → the default text, no notice", async (_name, reply, text) => {
    const t = await openAccount();
    t.http.script(REQUEST, reply);
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(button()).toHaveTextContent("Enviar link de confirmação");
  });

  it("two taps with the request held send once", async () => {
    const t = await openAccount();
    t.http.script(REQUEST, "hold");
    await fireEvent.press(button());
    await fireEvent.press(button());
    await flush();
    expect(t.http.callsTo(REQUEST)).toHaveLength(1);
    expect(button()).toHaveTextContent("Enviando…");
    expect(button()).toBeDisabled();
  });
});

describe("Minha conta: e-mail notifications (AC-08.5)", () => {
  const notificationSwitch = () => screen.getByRole("switch", { name: NOTIFICATIONS_LABEL });

  it.each<[string, AuthResponse]>([
    ["driver", DRIVER_SESSION],
    ["shipper", SHIPPER_SESSION],
  ])(
    "AC-08.5 %s: shows the switch on with the caption; turning it off PATCHes and updates the user",
    async (_role, session) => {
      const t = await openAccount({ session });
      expect(screen.getByText(NOTIFICATIONS_LABEL)).toBeOnTheScreen();
      expect(screen.getByText(NOTIFICATIONS_CAPTION)).toBeOnTheScreen();
      expect(notificationSwitch()).toBeChecked();

      const updated: AuthUser = { ...session.user, notifyByEmail: false };
      t.http.script(NOTIFICATIONS, { status: 200, body: updated });
      await fireEvent.press(notificationSwitch());
      await flush();

      const calls = t.http.callsTo(NOTIFICATIONS);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.init.method).toBe("PATCH");
      expect(JSON.parse(calls[0]?.init.body ?? "")).toEqual({ notifyByEmail: false });
      expect(calls[0]?.init.headers.Authorization).toBe(`Bearer ${session.token}`);
      expect(notificationSwitch()).not.toBeChecked();
      expect(t.store.getState()).toEqual({ status: "signedIn", user: updated });
      expect(t.session.current()).toEqual({ token: session.token, user: updated });
      expect(screen.queryByRole("alert")).toBeNull();

      t.http.script(NOTIFICATIONS, { status: 200, body: session.user });
      await fireEvent.press(notificationSwitch());
      await flush();
      expect(JSON.parse(t.http.callsTo(NOTIFICATIONS)[1]?.init.body ?? "")).toEqual({
        notifyByEmail: true,
      });
      expect(t.store.getState()).toEqual({ status: "signedIn", user: session.user });
      expect(notificationSwitch()).toBeChecked();
    },
  );

  it("AC-08.5 stays off after leaving and coming back to the Conta screen", async () => {
    const t = await openAccount();
    const updated: AuthUser = { ...DRIVER, notifyByEmail: false };
    t.http.script(NOTIFICATIONS, { status: 200, body: updated });
    await fireEvent.press(notificationSwitch());
    await flush();
    expect(notificationSwitch()).not.toBeChecked();

    await fireEvent.press(screen.getByText("Termos de uso e privacidade"));
    await flush();
    await back();
    await answerMe(t, updated);
    expect(screen).toHavePathname("/account");
    expect(notificationSwitch()).not.toBeChecked();
    expect(t.session.current()?.user.notifyByEmail).toBe(false);
  });

  it("AC-08.5 flips optimistically, sends once while busy and keeps the new value on success", async () => {
    const t = await openAccount();
    t.http.script(NOTIFICATIONS, "hold");
    await fireEvent.press(notificationSwitch());
    await flush();
    expect(notificationSwitch()).not.toBeChecked();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: DRIVER });
    await fireEvent.press(notificationSwitch());
    await flush();
    expect(t.http.callsTo(NOTIFICATIONS)).toHaveLength(1);

    const updated: AuthUser = { ...DRIVER, notifyByEmail: false };
    const held = t.http.callsTo(NOTIFICATIONS)[0];
    await act(async () => held?.answer({ status: 200, body: updated }));
    await flush();
    expect(t.http.callsTo(NOTIFICATIONS)).toHaveLength(1);
    expect(notificationSwitch()).not.toBeChecked();
    expect(t.store.getState()).toEqual({ status: "signedIn", user: updated });
  });

  it("AC-08.5 rolls back the switch and keeps the user when the PATCH fails", async () => {
    const t = await openAccount();
    t.http.script(NOTIFICATIONS, "hold");
    await fireEvent.press(notificationSwitch());
    await flush();
    expect(notificationSwitch()).not.toBeChecked();

    const held = t.http.callsTo(NOTIFICATIONS)[0];
    await act(async () => held?.answer("network"));
    await flush();
    expect(notificationSwitch()).toBeChecked();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    );
    expect(t.store.getState()).toEqual({ status: "signedIn", user: DRIVER });
    expect(t.session.current()?.user.notifyByEmail).toBe(true);
  });
});

describe("Minha conta: export data (AC-10.5)", () => {
  beforeEach(() => {
    jest.mocked(saveAccountExport).mockClear();
  });

  it.each<[string, AuthResponse]>([
    ["driver", DRIVER_SESSION],
    ["shipper", SHIPPER_SESSION],
  ])(
    "AC-10.5 %s: the action and caption show; tapping exports with the session and saves the JSON",
    async (_role, session) => {
      const t = await openAccount({ session });
      expect(screen.getByText("Baixar meus dados")).toBeOnTheScreen();
      expect(screen.getByText(EXPORT_CAPTION)).toBeOnTheScreen();
      expect(t.http.callsTo(EXPORT)).toHaveLength(0);
      expect(saveAccountExport).not.toHaveBeenCalled();

      const expected = exportFor(session);
      t.http.script(EXPORT, { status: 200, body: expected });
      await fireEvent.press(screen.getByRole("button", { name: "Baixar meus dados" }));
      await flush();

      const calls = t.http.callsTo(EXPORT);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.init.headers.Authorization).toBe(`Bearer ${session.token}`);
      expect(saveAccountExport).toHaveBeenCalledTimes(1);
      expect(saveAccountExport).toHaveBeenCalledWith(expected);
    },
  );

  it("AC-10.5 while exporting shows the busy state and a second tap sends nothing", async () => {
    const t = await openAccount();
    t.http.script(EXPORT, "hold");
    await fireEvent.press(screen.getByRole("button", { name: "Baixar meus dados" }));
    await flush();
    expect(t.http.callsTo(EXPORT)).toHaveLength(1);
    const busy = screen.getByRole("button", { name: "Baixando…" });
    expect(busy).toBeDisabled();
    await fireEvent.press(busy);
    await flush();
    expect(t.http.callsTo(EXPORT)).toHaveLength(1);
    expect(saveAccountExport).not.toHaveBeenCalled();

    const held = t.http.callsTo(EXPORT)[0];
    await act(async () => held?.answer({ status: 200, body: exportFor(DRIVER_SESSION) }));
    await flush();
    expect(saveAccountExport).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Baixar meus dados" })).toBeEnabled();
  });

  it("AC-10.5 429: shows the export limit message and saves nothing", async () => {
    const t = await openAccount();
    t.http.script(EXPORT, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "3600" },
    });
    await fireEvent.press(screen.getByRole("button", { name: "Baixar meus dados" }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(EXPORT_LIMIT_MESSAGE);
    expect(screen.getByRole("button", { name: "Baixar meus dados" })).toBeDisabled();
    expect(saveAccountExport).not.toHaveBeenCalled();
  });

  it("AC-10.5 other errors use the signed-in action text", async () => {
    const t = await openAccount();
    t.http.script(EXPORT, "network");
    await fireEvent.press(screen.getByRole("button", { name: "Baixar meus dados" }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    );
    expect(saveAccountExport).not.toHaveBeenCalled();
  });
});

describe("Minha conta: the 401 contract (plan 0015) and the account scope (plan 0012)", () => {
  it("same account: another tab stored a new token of A; the 401 → the neutral text, still in", async () => {
    const t = await openAccount({ tabs: true });
    t.session.otherTab.write(DRIVER_AGAIN, { notify: false });
    t.http.script(REQUEST, { status: 401, body: { code: "unauthorized" } });
    await press();
    await flush(); // the adoption of the newer session ends
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.queryByText(/Sua sessão terminou/)).toBeNull();
    expect(t.store.getState().status).toBe("signedIn");
    expect(t.store.getToken()).toBe(DRIVER_AGAIN.token);
    expect(screen).toHavePathname("/account");
  });

  it("same account: the scope aborted by a new token of A during the request → the neutral text", async () => {
    const t = await openAccount({ tabs: true });
    t.http.script(REQUEST, "hold");
    await press();
    await fromOutside(async () => t.session.otherTab.write(DRIVER_AGAIN));
    const held = t.http.callsTo(REQUEST)[0];
    expect(held?.init.signal.aborted).toBe(true);
    await act(async () => held?.answer(ACCEPTED));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(NEUTRAL);
    expect(screen.queryByText(/^Enviamos um link/)).toBeNull();
    expect(button()).toHaveTextContent("Enviar link de confirmação");
    expect(button()).toBeEnabled();
    expect(screen).toHavePathname("/account");
    expect(t.store.getToken()).toBe(DRIVER_AGAIN.token);
  });

  it("no newer session: the 401 ends it, and the login shows the session_expired notice", async () => {
    const t = await openAccount();
    t.http.script(REQUEST, { status: 401, body: { code: "unauthorized" } });
    await press();
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent("Sua sessão terminou. Entre de novo.");
  });

  it("another account adopted during the request: B's / with no way back, nothing of A drawn", async () => {
    const t = await openAccount({ tabs: true });
    t.http.script(REQUEST, "hold");
    await press();
    await fromOutside(async () => t.session.otherTab.write(SHIPPER_SESSION));
    const held = t.http.callsTo(REQUEST)[0];
    expect(held?.init.signal.aborted).toBe(true);
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
    await act(async () => held?.answer(ACCEPTED));
    await flush();
    expect(screen.queryByText(DRIVER.email, { exact: false })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    const requests = t.http.callsTo(REQUEST);
    expect(requests.map((call) => call.init.headers.Authorization)).toEqual([
      `Bearer ${DRIVER_SESSION.token}`,
    ]);
  });
});
