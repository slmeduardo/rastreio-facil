import { RESET_PASSWORD_PATH } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, type RenderRouterResult, screen } from "expo-router/testing-library";
import { TextInput } from "react-native";
import type { StoredSession } from "@/features/auth/session-format";
import {
  LINK_INVALID_MESSAGE,
  LINK_MALFORMED_MESSAGE,
  LINK_TEXTS,
  noLinkMessage,
} from "@/links/link-messages";
import { linkTokens } from "@/links/link-token";
import { captureLink } from "@/test/link-capture";
import {
  advance,
  createTestStore,
  flush,
  renderWithAuth,
  SHIPPER,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { ResetPasswordContent } from "./reset-password-screen";

const CONFIRM = "POST /auth/password-reset/confirm";
const TOKEN = `${"r".repeat(21)}-_${"R".repeat(20)}`;
const NEW_TOKEN = "n".repeat(43);
const PASSWORD = "senha-nova-1";
/** The account of the link, signed in by the `200` (a new session token). */
const RESET_SESSION = { token: "S".repeat(43), user: SHIPPER };

// Rules 2.6 and 13: nothing of the flow reaches a log, on success or on error.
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

/**
 * The real routes with `/reset-password` drawing `ResetPasswordContent` for `platform` (the
 * native jest project has `EXPO_OS` "ios"), signed out unless `session`.
 */
async function openReset(
  options: { session?: StoredSession; platform?: string; initialUrl?: string } = {},
) {
  const t = createTestStore({ session: options.session ?? null });
  const platform = options.platform ?? "web";
  const result = await renderWithAuth(t.store, {
    initialUrl: options.initialUrl ?? RESET_PASSWORD_PATH,
    routes: { "reset-password": () => <ResetPasswordContent platform={platform} /> },
  });
  return { ...t, result };
}

const field = () => screen.getByLabelText("Nova senha");
const button = () => screen.getByRole("button", { name: /^(Salvar nova senha|Salvando…)$/ });

async function typeAndSave(password = PASSWORD) {
  await fireEvent.changeText(field(), password);
  await fireEvent.press(button());
  await flush();
}

function sentBodies(http: ReturnType<typeof createTestStore>["http"]): unknown[] {
  return http.callsTo(CONFIRM).map((call) => JSON.parse(call.init.body ?? ""));
}

/** Rule 2.6: the tokens are in no route, param nor navigation state. */
function expectNoTokenInRoutes(result: RenderRouterResult) {
  expect(screen).toHaveSearchParams({});
  const state = JSON.stringify(result.getRouterState());
  expect(state).not.toContain(TOKEN);
  expect(state).not.toContain(NEW_TOKEN);
}

describe("ResetPasswordScreen: no request without a tap (contract, item 4)", () => {
  it.each([
    ["signed out", undefined],
    ["signed in", SHIPPER_SESSION],
  ])("%s: nothing on mount, after a minute nor on a remount", async (_name, session) => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const first = await openReset({ session });
    expect(field()).toBeOnTheScreen();
    await advance(60_000);
    expect(first.http.callsTo(CONFIRM)).toHaveLength(0);
    await first.result.unmount();
    const second = await openReset({ session });
    expect(field()).toBeOnTheScreen();
    await advance(60_000);
    expect(second.http.callsTo(CONFIRM)).toHaveLength(0);
  });
});

describe("ResetPasswordScreen: the link", () => {
  it.each(["web", "ios"])("no link on %s: its text and the exit, no form", async (platform) => {
    const { http } = await openReset({ platform });
    expect(screen.getByText(noLinkMessage(platform, RESET_PASSWORD_PATH))).toBeOnTheScreen();
    expect(screen.getByText("Ir para o início")).toBeOnTheScreen();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    expect(http.calls).toHaveLength(0);
  });

  it("opened without the link, then the link arrives: the form, no notice, no request", async () => {
    const { http } = await openReset();
    expect(screen.getByText(noLinkMessage("web", RESET_PASSWORD_PATH))).toBeOnTheScreen();
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    expect(field()).toHaveDisplayValue("");
    expect(screen.getByText("Crie uma nova senha para a sua conta.")).toBeOnTheScreen();
    expect(screen.queryByText(LINK_TEXTS[RESET_PASSWORD_PATH].replaced)).toBeNull();
    expect(http.calls).toHaveLength(0);
  });

  it("a cut link: the incomplete text, no form", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN.slice(1));
    await openReset();
    expect(screen.getByText(LINK_MALFORMED_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
  });

  it("another link with a password typed: empty field, the alert; the next save sends the new token", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http, result } = await openReset();
    await fireEvent.changeText(field(), PASSWORD);
    await captureLink(RESET_PASSWORD_PATH, NEW_TOKEN);
    expect(field()).toHaveDisplayValue("");
    expect(screen.getByRole("alert")).toHaveTextContent(LINK_TEXTS[RESET_PASSWORD_PATH].replaced);
    expect(http.calls).toHaveLength(0);
    expectNoTokenInRoutes(result);
    http.script(CONFIRM, "hold");
    await typeAndSave("outra-senha-2");
    expect(sentBodies(http)).toEqual([{ token: NEW_TOKEN, password: "outra-senha-2" }]);
  });
});

describe("ResetPasswordScreen: before sending (rule 11)", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("AC-03.7 9 characters: the field text, the focus on the field, nothing sent", async () => {
    const focus = jest
      .spyOn(TextInput.prototype as unknown as { focus(): void }, "focus")
      .mockClear();
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http } = await openReset();
    await typeAndSave("123456789");
    expect(screen.getByText("A senha precisa ter pelo menos 10 caracteres.")).toBeOnTheScreen();
    expect(focus).toHaveBeenCalledTimes(1);
    expect(http.calls).toHaveLength(0);
  });

  it("AC-03.7 the help says Pelo menos 10 caracteres, with the new-password hints and locks", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    await openReset();
    expect(field().props.autoComplete).toBe("new-password");
    expect(field().props.textContentType).toBe("newPassword");
    expect(field().props.passwordRules).toBe("minlength: 10; maxlength: 128;");
    expect(screen.getByText("Pelo menos 10 caracteres")).toBeOnTheScreen();
    expect(field().props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(field().props.secureTextEntry).toBe(false);
  });

  it("AC-03.7 signed out: the other-devices line and no signed-in warning", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    await openReset();
    expect(screen.getByText("Ao salvar, você sai dos outros aparelhos.")).toBeOnTheScreen();
    expect(screen.queryByText(/Você está conectado como/)).toBeNull();
  });

  it("AC-03.7 signed in: the connection warning and the other-devices line, masked email only", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    await openReset({ session: SHIPPER_SESSION });
    expect(
      screen.getByText(
        "Você está conectado como b…@example.com. Ao salvar a nova senha, você entra na conta deste link.",
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText("Ao salvar, você sai dos outros aparelhos.")).toBeOnTheScreen();
    expect(screen.queryByText(SHIPPER.email, { exact: false })).toBeNull();
  });
});

describe("ResetPasswordScreen: the 200 (rule 3)", () => {
  it("sends { token, password }, stores the session, forgets the link and shows the whole email", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http, session, result } = await openReset();
    http.script(CONFIRM, { status: 200, body: RESET_SESSION });
    await typeAndSave();
    expect(sentBodies(http)).toEqual([{ token: TOKEN, password: PASSWORD }]);
    expect(session.current()).toEqual(RESET_SESSION);
    expect(screen).toHavePathname("/");
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBeNull();
    expectNoTokenInRoutes(result);
  });

  it.each([
    ["opened directly, signed out", undefined, undefined],
    ["pushed over the login, signed out", undefined, "/login"],
    ["pushed over the home of the same account", SHIPPER_SESSION, "/"],
  ])("%s: / with nothing to go back to", async (_name, session, below) => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http } = await openReset({ session, initialUrl: below ?? RESET_PASSWORD_PATH });
    if (below !== undefined) {
      await act(async () => {
        router.push(RESET_PASSWORD_PATH);
      });
      await flush();
      expect(router.canGoBack()).toBe(true);
    }
    http.script(CONFIRM, { status: 200, body: RESET_SESSION });
    await typeAndSave();
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByRole("header", { name: "Cargas ativas" })).toBeOnTheScreen();
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
  });
});

describe("ResetPasswordScreen: errors", () => {
  it("invalid_token: the invalid text, the link forgotten; the same link again changes nothing", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http } = await openReset();
    http.script(CONFIRM, { status: 400, body: { code: "invalid_token" } });
    await typeAndSave();
    expect(screen.getByText(LINK_INVALID_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBeNull();
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    expect(screen.getByText(LINK_INVALID_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    expect(http.callsTo(CONFIRM)).toHaveLength(1);
  });

  it("invalid_body with token: the incomplete text, and the link stays", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http } = await openReset();
    http.script(CONFIRM, { status: 400, body: { code: "invalid_body", fields: ["token"] } });
    await typeAndSave();
    expect(screen.getByText(LINK_MALFORMED_MESSAGE)).toBeOnTheScreen();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
  });

  it("invalid_body with password: the field text, the password and the link stay", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http } = await openReset();
    http.script(CONFIRM, { status: 400, body: { code: "invalid_body", fields: ["password"] } });
    await typeAndSave();
    expect(field().props.accessibilityHint).toBe("Confira a senha.");
    expect(field()).toHaveDisplayValue(PASSWORD);
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
  });

  it("429 with Retry-After 720: the invalid link with the wait, no form and no second POST", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http } = await openReset();
    http.script(CONFIRM, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "720" },
    });
    await typeAndSave();
    const text =
      "Link inválido ou muitas tentativas. Tente de novo em 12 minutos ou peça um link novo.";
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBeNull();
    await advance(720_000);
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    expect(http.callsTo(CONFIRM)).toHaveLength(1);
  });

  it.each([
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
  ] as const)(
    "%s: the default text, the link and the password stay; resent after the wait",
    async (_name, reply, text) => {
      await captureLink(RESET_PASSWORD_PATH, TOKEN);
      const { http } = await openReset();
      http.script(CONFIRM, reply, { status: 200, body: RESET_SESSION });
      await typeAndSave();
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(field()).toHaveDisplayValue(PASSWORD);
      expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(TOKEN);
      await advance(2_000);
      await fireEvent.press(button());
      await flush();
      expect(sentBodies(http)).toEqual([
        { token: TOKEN, password: PASSWORD },
        { token: TOKEN, password: PASSWORD },
      ]);
      expect(screen).toHavePathname("/");
    },
  );

  it("two taps with the request held send once", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http } = await openReset();
    http.script(CONFIRM, "hold");
    await fireEvent.changeText(field(), PASSWORD);
    await fireEvent.press(button());
    await fireEvent.press(button());
    await flush();
    expect(http.callsTo(CONFIRM)).toHaveLength(1);
    expect(button()).toHaveTextContent("Salvando…");
    expect(button()).toBeDisabled();
  });

  it("a session the device cannot store: the message, the login link, the link forgotten", async () => {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const { http, session } = await openReset();
    http.script(CONFIRM, { status: 200, body: RESET_SESSION });
    session.storage.failWrite = true;
    await typeAndSave();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sua senha foi trocada, mas não foi possível guardar a sessão neste aparelho. Entre com a senha nova.",
    );
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBeNull();
    await fireEvent.press(screen.getByText("Ir para o login"));
    await flush();
    expect(screen).toHavePathname("/login");
  });
});

describe("ResetPasswordScreen: a new link during the request", () => {
  async function heldWithNewLink() {
    await captureLink(RESET_PASSWORD_PATH, TOKEN);
    const t = await openReset();
    t.http.script(CONFIRM, "hold");
    await typeAndSave();
    const held = t.http.callsTo(CONFIRM)[0];
    if (held === undefined) throw new Error("no confirm request");
    await captureLink(RESET_PASSWORD_PATH, NEW_TOKEN);
    expect(field()).toHaveDisplayValue("");
    return { ...t, held };
  }

  it("invalid_token of the old link: the form of the new link stays, and the new link too", async () => {
    const { held } = await heldWithNewLink();
    await act(async () => held.answer({ status: 400, body: { code: "invalid_token" } }));
    await flush();
    expect(field()).toBeOnTheScreen();
    expect(screen.queryByText(LINK_INVALID_MESSAGE)).toBeNull();
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(NEW_TOKEN);
  });

  it("a final outcome stays: X stored-failed, then Y's invalid_token changes nothing", async () => {
    const { held, http, session } = await heldWithNewLink();
    await typeAndSave("outra-senha-2");
    const second = http.callsTo(CONFIRM)[1];
    if (second === undefined) throw new Error("no second confirm request");
    session.storage.failWrite = true;
    await act(async () => held.answer({ status: 200, body: RESET_SESSION }));
    await flush();
    const changed =
      "Sua senha foi trocada, mas não foi possível guardar a sessão neste aparelho. Entre com a senha nova.";
    expect(screen.getByRole("alert")).toHaveTextContent(changed);
    await act(async () => second.answer({ status: 400, body: { code: "invalid_token" } }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent(changed);
    expect(screen.queryByText(LINK_INVALID_MESSAGE)).toBeNull();
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
  });

  it("200 of the old link ends the flow: / with the whole email, the new link kept unused", async () => {
    const { held, http } = await heldWithNewLink();
    await act(async () => held.answer({ status: 200, body: RESET_SESSION }));
    await flush();
    expect(screen).toHavePathname("/");
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBe(NEW_TOKEN);
    expect(http.callsTo(CONFIRM)).toHaveLength(1);
  });
});

describe("ResetPasswordScreen: Pedir um novo link (plan 0016)", () => {
  const REQUEST_NEW = "Pedir um novo link";
  const PROBLEMS = [
    ["no link", "none"],
    ["a cut link", "cut"],
    ["invalid_token", "invalid"],
  ] as const;

  /** The screen showing one of the three link problems. */
  async function openProblem(problem: "none" | "cut" | "invalid", session?: StoredSession) {
    if (problem !== "none") {
      await captureLink(RESET_PASSWORD_PATH, problem === "cut" ? TOKEN.slice(1) : TOKEN);
    }
    const t = await openReset({ session });
    if (problem === "invalid") {
      t.http.script(CONFIRM, { status: 400, body: { code: "invalid_token" } });
      await typeAndSave();
    }
    expect(screen.queryByLabelText("Nova senha")).toBeNull();
    return t;
  }

  it.each(PROBLEMS)(
    "signed out, %s: opens /forgot-password in place of the link, the login below",
    async (_name, problem) => {
      await openProblem(problem);
      await fireEvent.press(screen.getByText(REQUEST_NEW));
      await flush();
      expect(screen).toHavePathname("/forgot-password");
      expect(screen.getByLabelText("E-mail")).toHaveDisplayValue("");
      await act(async () => {
        router.back();
      });
      await flush();
      expect(screen).toHavePathname("/login");
    },
  );

  it("signed out: Voltar para o login reaches /login with nothing to go back to", async () => {
    await openProblem("none");
    await fireEvent.press(screen.getByText(REQUEST_NEW));
    await flush();
    await fireEvent.press(screen.getByText("Voltar para o login"));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(router.canGoBack()).toBe(false);
  });

  it.each(PROBLEMS)(
    "signed in, %s: no link to ask for one, the exit stays",
    async (_name, problem) => {
      await openProblem(problem, SHIPPER_SESSION);
      expect(screen.queryByText(REQUEST_NEW)).toBeNull();
      expect(screen.getByText("Ir para o início")).toBeOnTheScreen();
    },
  );
});
