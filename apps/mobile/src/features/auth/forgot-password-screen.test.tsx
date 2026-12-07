import { router } from "expo-router";
import { fireEvent, type RenderRouterResult, screen } from "expo-router/testing-library";
import { AccessibilityInfo, TextInput } from "react-native";
import type { StoredSession } from "@/features/auth/session-format";
import {
  advance,
  createTestStore,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";
import { colors } from "@/theme";
import { sentMessage } from "./forgot-password-screen";

const REQUEST = "POST /auth/password-reset/request";
const PATH = "/forgot-password";
const EMAIL = "ana@example.com";
const OTHER = "bia@example.com";
const SENT_WAITING =
  "Se houver uma conta com ana@example.com, enviamos um link para criar uma nova senha. Confira também a caixa de spam. Você pode pedir de novo em 1 minuto.";
const SENT_AGAIN =
  "Se houver uma conta com ana@example.com, enviamos um link para criar uma nova senha. Confira também a caixa de spam. Não chegou? Você pode pedir de novo.";
const TOO_MANY = "Muitas tentativas. Tente de novo em 12 minutos.";
const BUSY_TEXT = "O serviço está ocupado. Tente de novo em alguns segundos.";
const ACCEPTED = { status: 202 };
const TOO_MANY_REPLY = {
  status: 429,
  body: { code: "too_many_attempts" },
  headers: { "Retry-After": "720" },
};
const BUSY_REPLY = {
  status: 503,
  body: { code: "service_unavailable" },
  headers: { "Retry-After": "2" },
};

// Rules 2.6 and 13: nothing typed reaches a log, on success or on error.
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

async function openForgot(options: { session?: StoredSession } = {}) {
  const t = createTestStore({ session: options.session ?? null });
  const result = await renderWithAuth(t.store, { initialUrl: PATH });
  return { ...t, result };
}

const field = () => screen.getByLabelText("E-mail");
const button = () =>
  screen.getByRole("button", { name: /^(Enviar link|Enviar de novo|Enviando…)$/ });

async function typeEmail(text: string) {
  await fireEvent.changeText(field(), text);
}

async function press() {
  await fireEvent.press(button());
  await flush();
}

/** "send" on the keyboard: calls the screen's `send` directly, past the button. */
async function keyboardSend() {
  await fireEvent(field(), "submitEditing");
  await flush();
}

function sentEmails(http: ReturnType<typeof createTestStore>["http"]): unknown[] {
  return http.callsTo(REQUEST).map((call) => JSON.parse(call.init.body ?? ""));
}

/** Rules 2.6 and 13: the email is in no route, param nor navigation state. */
function expectNoEmailInRoutes(result: RenderRouterResult, email: string) {
  expect(screen).toHaveSearchParams({});
  expect(JSON.stringify(result.getRouterState())).not.toContain(email);
}

/** The screen with `EMAIL` sent (`202`) and the wait running. */
async function sentOnce() {
  const t = await openForgot();
  t.http.script(REQUEST, ACCEPTED);
  await typeEmail(EMAIL);
  await press();
  expect(screen.getByRole("alert")).toHaveTextContent(SENT_WAITING);
  return t;
}

describe("sentMessage", () => {
  it.each([
    [EMAIL, true, SENT_WAITING],
    [EMAIL, false, SENT_AGAIN],
    [
      "Bia@Example.com",
      true,
      "Se houver uma conta com Bia@Example.com, enviamos um link para criar uma nova senha. Confira também a caixa de spam. Você pode pedir de novo em 1 minuto.",
    ],
  ])("%s, waiting %s", (email, coolingDown, text) => {
    expect(sentMessage(email, coolingDown)).toBe(text);
  });
});

describe("ForgotPasswordScreen: before sending (rule 11)", () => {
  it.each(["", "ana@"])(
    "%j: the field text, the focus on the field, nothing sent",
    async (text) => {
      const focus = jest
        .spyOn(TextInput.prototype as unknown as { focus(): void }, "focus")
        .mockClear();
      try {
        const { http } = await openForgot();
        await typeEmail(text);
        await press();
        expect(screen.getByText("Digite um e-mail válido.")).toBeOnTheScreen();
        expect(field().props.accessibilityHint).toBe("Digite um e-mail válido.");
        expect(focus).toHaveBeenCalledTimes(1);
        expect(http.calls).toHaveLength(0);
      } finally {
        focus.mockRestore();
      }
    },
  );

  it("starts empty, with the email hints of the login", async () => {
    await openForgot();
    expect(field()).toHaveDisplayValue("");
    expect(field().props.autoComplete).toBe("username");
    expect(field().props.textContentType).toBe("username");
    expect(field().props.keyboardType).toBe("email-address");
    expect(field().props.returnKeyType).toBe("send");
    expect(button()).toHaveTextContent("Enviar link");
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("ForgotPasswordScreen: the 202 (rule 3)", () => {
  it("sends the normalized email; the notice, the button off, the text kept, nobody signed in", async () => {
    const { http, session, store, result } = await openForgot();
    http.script(REQUEST, ACCEPTED);
    await typeEmail(" Ana@Example.COM ");
    await press();
    expect(sentEmails(http)).toEqual([{ email: EMAIL }]);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(SENT_WAITING);
    expect(alert).toHaveStyle({ color: colors.label });
    expect(button()).toHaveTextContent("Enviar de novo");
    expect(button()).toBeDisabled();
    expect(field()).toHaveDisplayValue(" Ana@Example.COM ");
    expect(session.current()).toBeNull();
    expect(store.getState().status).toBe("signedOut");
    expect(screen).toHavePathname(PATH);
    expectNoEmailInRoutes(result, EMAIL);
  });

  it("a minute of wait: no request from the button nor the keyboard, then Não chegou?", async () => {
    const { http } = await sentOnce();
    await press();
    await keyboardSend();
    await advance(59_000);
    expect(button()).toBeDisabled();
    await keyboardSend();
    expect(http.callsTo(REQUEST)).toHaveLength(1);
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
      const { http } = await sentOnce();
      await advance(60_000);
      http.script(REQUEST, ACCEPTED);
      await press();
      expect(sentEmails(http)).toEqual([{ email: EMAIL }, { email: EMAIL }]);
      expect(announce).toHaveBeenCalledTimes(3);
      expect(announce).toHaveBeenNthCalledWith(1, SENT_WAITING);
      expect(announce).toHaveBeenNthCalledWith(2, SENT_AGAIN);
      expect(announce).toHaveBeenNthCalledWith(3, SENT_WAITING);
    } finally {
      announce.mockRestore();
    }
  });
});

describe("ForgotPasswordScreen: editing the email during the wait (security-privacy 1)", () => {
  it("another email: no notice, Enviar link on; it goes out and starts its own wait", async () => {
    const { http } = await sentOnce();
    await typeEmail(OTHER);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(button()).toHaveTextContent("Enviar link");
    expect(button()).toBeEnabled();
    http.script(REQUEST, ACCEPTED);
    await press();
    expect(sentEmails(http)).toEqual([{ email: EMAIL }, { email: OTHER }]);
    expect(screen.getByRole("alert")).toHaveTextContent(SENT_WAITING.replace(EMAIL, OTHER));
    expect(button()).toHaveTextContent("Enviar de novo");
    expect(button()).toBeDisabled();
  });

  it.each(["ana@example.com", " ANA@example.com"])(
    "back to the same email (%j): the notice still waiting, off, nothing sent",
    async (again) => {
      const { http } = await sentOnce();
      await typeEmail("ana@example.co");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(button()).toBeEnabled();
      await typeEmail(again);
      expect(screen.getByRole("alert")).toHaveTextContent(SENT_WAITING);
      expect(button()).toHaveTextContent("Enviar de novo");
      expect(button()).toBeDisabled();
      await press();
      await keyboardSend();
      expect(http.callsTo(REQUEST)).toHaveLength(1);
    },
  );
});

describe("ForgotPasswordScreen: errors", () => {
  it("429 with Retry-After 720: the wait text, off with one POST, then on and the text gone", async () => {
    const { http } = await openForgot();
    http.script(REQUEST, TOO_MANY_REPLY);
    await typeEmail(EMAIL);
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(TOO_MANY);
    expect(screen.getByRole("alert")).toHaveStyle({ color: colors.danger });
    expect(button()).toBeDisabled();
    await keyboardSend();
    expect(http.callsTo(REQUEST)).toHaveLength(1);
    await advance(720_000);
    expect(button()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("429 after a 202: the wait text, then the notice of the 202 again, with Não chegou?", async () => {
    const { http } = await sentOnce();
    await advance(60_000);
    http.script(REQUEST, TOO_MANY_REPLY);
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(TOO_MANY);
    await advance(720_000);
    expect(screen.getByRole("alert")).toHaveTextContent(SENT_AGAIN);
    expect(button()).toBeEnabled();
  });

  it("429 after a 202, then another email: still off with the 429 text, until the wait ends", async () => {
    const { http } = await sentOnce();
    await advance(60_000);
    http.script(REQUEST, TOO_MANY_REPLY);
    await press();
    await typeEmail(OTHER);
    expect(button()).toHaveTextContent("Enviar link");
    expect(button()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(TOO_MANY);
    await press();
    await keyboardSend();
    expect(http.callsTo(REQUEST)).toHaveLength(2);
    await advance(720_000);
    expect(button()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    http.script(REQUEST, ACCEPTED);
    await press();
    expect(sentEmails(http)).toEqual([{ email: EMAIL }, { email: EMAIL }, { email: OTHER }]);
  });

  it.each([
    ["503 with Retry-After 2", BUSY_REPLY, BUSY_TEXT],
    [
      "no network",
      "network",
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    ],
  ] as const)(
    "%s: the default text, the email stays; resent after the wait",
    async (_name, reply, text) => {
      const { http } = await openForgot();
      http.script(REQUEST, reply, ACCEPTED);
      await typeEmail(EMAIL);
      await press();
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(field()).toHaveDisplayValue(EMAIL);
      await advance(2_000);
      await press();
      expect(sentEmails(http)).toEqual([{ email: EMAIL }, { email: EMAIL }]);
      expect(screen.getByRole("alert")).toHaveTextContent(SENT_WAITING);
    },
  );

  it("503 after a 202: its text stays after the button is back, editing changes nothing", async () => {
    const { http } = await sentOnce();
    await advance(60_000);
    http.script(REQUEST, BUSY_REPLY);
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(BUSY_TEXT);
    await typeEmail(OTHER);
    expect(button()).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent(BUSY_TEXT);
    await typeEmail(EMAIL);
    await advance(2_000);
    expect(button()).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(BUSY_TEXT);
    http.script(REQUEST, ACCEPTED);
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(SENT_WAITING);
    expect(http.callsTo(REQUEST)).toHaveLength(3);
  });

  it("400 invalid_body with email: the field text and the general text", async () => {
    const { http } = await openForgot();
    http.script(REQUEST, { status: 400, body: { code: "invalid_body", fields: ["email"] } });
    await typeEmail(EMAIL);
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent("Confira os campos destacados.");
    expect(field().props.accessibilityHint).toBe("Digite um e-mail válido.");
  });

  it("two taps with the request held send once", async () => {
    const { http } = await openForgot();
    http.script(REQUEST, "hold");
    await typeEmail(EMAIL);
    await fireEvent.press(button());
    await fireEvent.press(button());
    await flush();
    expect(http.callsTo(REQUEST)).toHaveLength(1);
    expect(button()).toHaveTextContent("Enviando…");
    expect(button()).toBeDisabled();
  });

  it("puts the email in no route, on error and on success", async () => {
    const { http, result } = await openForgot();
    http.script(REQUEST, TOO_MANY_REPLY);
    await typeEmail(EMAIL);
    await press();
    expectNoEmailInRoutes(result, EMAIL);
    await advance(720_000);
    http.script(REQUEST, ACCEPTED);
    await press();
    expect(screen.getByRole("alert")).toHaveTextContent(SENT_WAITING);
    expectNoEmailInRoutes(result, EMAIL);
  });
});

describe("ForgotPasswordScreen: the routes", () => {
  it("opened directly: Voltar para o login reaches /login with nothing to go back to", async () => {
    await openForgot();
    expect(screen).toHavePathname(PATH);
    await fireEvent.press(screen.getByText("Voltar para o login"));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(router.canGoBack()).toBe(false);
  });

  it("signed in: the guard sends to /", async () => {
    await openForgot({ session: DRIVER_SESSION });
    expect(screen).toHavePathname("/");
    expect(screen.queryByText("Voltar para o login")).toBeNull();
  });
});
