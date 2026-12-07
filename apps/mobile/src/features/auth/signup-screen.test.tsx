import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { AccessibilityInfo, TextInput } from "react-native";
import {
  advance,
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";

const HOME = /Conclua a carga e receba/;
const SIGNUP = "POST /auth/signup";
const TERMS_LABEL = "Li e aceito os termos de uso e a política de privacidade";
const TERMS_TEXT =
  "Os termos de uso e a política de privacidade serão publicados antes do lançamento.";
const ROLE_ERROR = "Escolha o tipo de conta.";
const TERMS_ERROR = "Para criar a conta, aceite os termos.";

async function openSignup() {
  const t = createTestStore();
  const result = await renderWithAuth(t.store, { initialUrl: "/signup" });
  return { ...t, result };
}

const button = () => screen.getByRole("button", { name: /^(Criar conta|Criando conta…)$/ });
const shipperCard = () => screen.getByRole("radio", { name: /^Sou embarcador/ });
const driverCard = () => screen.getByRole("radio", { name: /^Sou motorista/ });
const termsBox = () => screen.getByRole("checkbox", { name: TERMS_LABEL });

async function fill(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText("E-mail"), email);
  await fireEvent.changeText(screen.getByLabelText("Senha"), password);
}

/** A complete, valid form as a driver. */
async function fillAll(email = "ana@example.com", password = "segredo-123") {
  await fireEvent.press(driverCard());
  await fill(email, password);
  await fireEvent.press(termsBox());
}

async function pressCreate() {
  await fireEvent.press(button());
  await flush();
}

/** The labels of the text inputs focused since the spy started (the mock records `this`). */
function focusedLabels(spy: jest.SpyInstance): unknown[] {
  return spy.mock.contexts.map((context: unknown) =>
    typeof context === "object" && context !== null && "props" in context
      ? (context.props as { accessibilityLabel?: unknown }).accessibilityLabel
      : undefined,
  );
}

describe("SignupScreen: account type (rule 3)", () => {
  it("no card is chosen at first; a tap chooses one, and a second tap keeps it", async () => {
    await openSignup();
    expect(shipperCard()).not.toBeChecked();
    expect(driverCard()).not.toBeChecked();
    expect(
      screen.getByText(
        "O tipo de conta não muda depois. Quem for embarcador e motorista usa dois e-mails.",
      ),
    ).toBeOnTheScreen();
    await fireEvent.press(driverCard());
    expect(driverCard()).toBeChecked();
    expect(shipperCard()).not.toBeChecked();
    await fireEvent.press(driverCard());
    expect(driverCard()).toBeChecked();
  });
});

describe("SignupScreen: before sending (rules 3, 11 and 13)", () => {
  let announce: jest.SpyInstance;
  let focus: jest.SpyInstance;

  beforeEach(() => {
    // Both are already jest.fn() in the preset: spyOn returns them as they are, so clear the calls.
    announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockClear();
    focus = jest.spyOn(TextInput.prototype as unknown as { focus(): void }, "focus").mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("empty: every field text, the role announced, and nothing sent", async () => {
    const { http } = await openSignup();
    await pressCreate();
    expect(screen.getByText("Digite um e-mail válido.")).toBeOnTheScreen();
    expect(screen.getByText("A senha precisa ter pelo menos 8 caracteres.")).toBeOnTheScreen();
    const alerts = screen.getAllByRole("alert");
    expect(alerts.map((alert) => alert.props.children)).toEqual([ROLE_ERROR, TERMS_ERROR]);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(ROLE_ERROR);
    expect(focusedLabels(focus)).toEqual([]);
    expect(http.calls).toHaveLength(0);
  });

  it("the focus follows the screen order: email before password", async () => {
    await openSignup();
    await fireEvent.press(driverCard());
    await fill("ana", "curta");
    await pressCreate();
    expect(focusedLabels(focus)).toEqual(["E-mail"]);
    await fireEvent.changeText(screen.getByLabelText("E-mail"), "ana@example.com");
    await pressCreate();
    expect(focusedLabels(focus)).toEqual(["E-mail", "Senha"]);
    expect(announce).not.toHaveBeenCalled();
  });

  it("only the terms missing: only their text, announced, nothing sent", async () => {
    const { http } = await openSignup();
    await fireEvent.press(driverCard());
    await fill("ana@example.com", "segredo-123");
    await pressCreate();
    expect(screen.getByRole("alert")).toHaveTextContent(TERMS_ERROR);
    expect(screen.queryByText("Digite um e-mail válido.")).toBeNull();
    expect(screen.queryByText(ROLE_ERROR)).toBeNull();
    expect(announce).toHaveBeenCalledWith(TERMS_ERROR);
    expect(http.calls).toHaveLength(0);
  });

  it("choosing a role or checking the box clears only its own text", async () => {
    await openSignup();
    await pressCreate();
    await fireEvent.press(shipperCard());
    expect(screen.queryByText(ROLE_ERROR)).toBeNull();
    expect(screen.getByText(TERMS_ERROR)).toBeOnTheScreen();
    await fireEvent.press(termsBox());
    expect(screen.queryByText(TERMS_ERROR)).toBeNull();
    expect(screen.getByText("Digite um e-mail válido.")).toBeOnTheScreen();
  });
});

describe("SignupScreen: sending", () => {
  it("posts the normalized body, stores the session and shows the home of the role", async () => {
    const { http, session } = await openSignup();
    http.script(SIGNUP, { status: 201, body: DRIVER_SESSION });
    await fillAll("  Ana@Example.COM ", "segredo-123");
    await pressCreate();
    expect(http.callsTo(SIGNUP)).toHaveLength(1);
    expect(http.callsTo(SIGNUP)[0]?.route).toBe(SIGNUP);
    expect(JSON.parse(http.callsTo(SIGNUP)[0]?.init.body ?? "")).toEqual({
      email: "ana@example.com",
      password: "segredo-123",
      role: "driver",
      acceptedTermsVersion: "draft",
    });
    expect(session.current()).toEqual(DRIVER_SESSION);
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
  });

  it("one request at a time: two taps with the fetch held send once", async () => {
    const { http } = await openSignup();
    http.script(SIGNUP, "hold");
    await fillAll();
    await fireEvent.press(button());
    await fireEvent.press(button());
    await flush();
    expect(http.calls).toHaveLength(1);
    expect(button()).toHaveTextContent("Criando conta…");
    expect(button()).toBeBusy();
    expect(button()).toBeDisabled();
    expect(driverCard()).toBeDisabled();
    expect(termsBox()).toBeDisabled();
  });

  it("409 email_taken: the alert and the login link; the form stays; back to the login", async () => {
    const { http } = await openSignup();
    http.script(SIGNUP, { status: 409, body: { code: "email_taken" } });
    await fillAll();
    await pressCreate();
    expect(screen.getByRole("alert")).toHaveTextContent("Este e-mail já tem uma conta.");
    expect(screen.getByLabelText("E-mail")).toHaveDisplayValue("ana@example.com");
    expect(screen.getByLabelText("Senha")).toHaveDisplayValue("segredo-123");
    expect(driverCard()).toBeChecked();
    expect(termsBox()).toBeChecked();
    await fireEvent.press(screen.getByText("Ir para o login"));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(router.canGoBack()).toBe(false);
  });

  it("409 email_taken: editing the email takes the alert away", async () => {
    const { http } = await openSignup();
    http.script(SIGNUP, { status: 409, body: { code: "email_taken" } });
    await fillAll();
    await pressCreate();
    await fireEvent.changeText(screen.getByLabelText("E-mail"), "ana2@example.com");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Ir para o login")).toBeNull();
    expect(screen.queryByText("Esqueci a senha")).toBeNull();
  });

  it("409 email_taken: Esqueci a senha opens the empty screen over the signup (plan 0016)", async () => {
    const { http, result } = await openSignup();
    expect(screen.queryByText("Esqueci a senha")).toBeNull();
    http.script(SIGNUP, { status: 409, body: { code: "email_taken" } });
    await fillAll();
    await pressCreate();
    await fireEvent.press(screen.getByText("Esqueci a senha"));
    await flush();
    expect(screen).toHavePathname("/forgot-password");
    expect(screen).toHaveSearchParams({});
    expect(JSON.stringify(result.getRouterState())).not.toContain("ana@example.com");
    expect(screen.getByLabelText("E-mail")).toHaveDisplayValue("");
    await fireEvent.press(screen.getByText("Voltar para o login"));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(router.canGoBack()).toBe(false);
  });

  it("409 terms_outdated: the default text, and the box stays checked", async () => {
    const { http } = await openSignup();
    http.script(SIGNUP, { status: 409, body: { code: "terms_outdated" } });
    await fillAll();
    await pressCreate();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Os termos de uso mudaram. Atualize o app (ou recarregue a página) para ver a versão nova.",
    );
    expect(termsBox()).toBeChecked();
    expect(screen.queryByText("Esqueci a senha")).toBeNull();
  });

  it("400 invalid_body with fields: role → the text under the cards", async () => {
    const { http } = await openSignup();
    http.script(SIGNUP, { status: 400, body: { code: "invalid_body", fields: ["role"] } });
    await fillAll();
    await pressCreate();
    expect(screen.getByText("Confira os campos destacados.")).toBeOnTheScreen();
    expect(screen.getByText(ROLE_ERROR)).toBeOnTheScreen();
  });

  it("429 with Retry-After 720: off until the wait ends, one request", async () => {
    const { http } = await openSignup();
    http.script(SIGNUP, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "720" },
    });
    await fillAll();
    await pressCreate();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Muitas tentativas. Tente de novo em 12 minutos.",
    );
    expect(button()).toBeDisabled();
    await fireEvent(screen.getByLabelText("Senha"), "submitEditing");
    await advance(720_000);
    expect(button()).toBeEnabled();
    expect(http.calls).toHaveLength(1);
  });

  it("a session the device cannot store → the message, still on the signup", async () => {
    const { http, session } = await openSignup();
    http.script(SIGNUP, { status: 201, body: DRIVER_SESSION });
    session.storage.failWrite = true;
    await fillAll();
    await pressCreate();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não foi possível guardar a sessão neste aparelho. Tente de novo.",
    );
    expect(screen).toHavePathname("/signup");
    expect(session.current()).toBeNull();
  });
});

describe("SignupScreen: the terms (rule 13)", () => {
  it("shows the version; Ler os termos opens them and back keeps the form", async () => {
    await openSignup();
    expect(screen.getByText("Versão: provisória (draft)")).toBeOnTheScreen();
    await fillAll();
    await fireEvent.press(screen.getByText("Ler os termos"));
    await flush();
    expect(screen).toHavePathname("/terms");
    expect(screen.getByText(TERMS_TEXT)).toBeOnTheScreen();
    await fromRouter(() => router.back());
    expect(screen).toHavePathname("/signup");
    expect(screen.getByLabelText("E-mail")).toHaveDisplayValue("ana@example.com");
    expect(driverCard()).toBeChecked();
    expect(termsBox()).toBeChecked();
  });
});

describe("SignupScreen: password managers and the keyboard", () => {
  it("new-password hints, the length help, and the password locks of plan 0010", async () => {
    await openSignup();
    const email = screen.getByLabelText("E-mail");
    expect(email.props.autoComplete).toBe("username");
    expect(email.props.textContentType).toBe("username");
    expect(email.props.keyboardType).toBe("email-address");
    const password = screen.getByLabelText("Senha");
    expect(password.props.autoComplete).toBe("new-password");
    expect(password.props.textContentType).toBe("newPassword");
    expect(password.props.passwordRules).toBe("minlength: 8; maxlength: 128;");
    expect(password.props.accessibilityHint).toBe("De 8 a 128 caracteres.");
    expect(screen.getByText("De 8 a 128 caracteres.")).toBeOnTheScreen();
    const off = { autoCorrect: false, autoCapitalize: "none", spellCheck: false };
    const locks = () => {
      const { autoCorrect, autoCapitalize, spellCheck, secureTextEntry } =
        screen.getByLabelText("Senha").props;
      return { autoCorrect, autoCapitalize, spellCheck, secureTextEntry };
    };
    expect(locks()).toEqual({ ...off, secureTextEntry: true });
    await fireEvent.press(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(locks()).toEqual({ ...off, secureTextEntry: false });
  });
});

describe("SignupScreen: rules 2.6 and 13", () => {
  it("logs nothing and puts nothing in the route, on error and on success", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((method) =>
      jest.spyOn(console, method),
    );
    try {
      const { http, result } = await openSignup();
      http.script(
        SIGNUP,
        { status: 409, body: { code: "email_taken" } },
        { status: 201, body: DRIVER_SESSION },
      );
      await fillAll(DRIVER.email);
      await pressCreate();
      expect(result.getPathnameWithParams()).toBe("/signup");
      expect(result.getSearchParams()).toEqual({});
      await pressCreate();
      expect(result.getPathnameWithParams()).toBe("/");
      expect(result.getSearchParams()).toEqual({});
      expect(JSON.stringify(result.getRouterState())).not.toContain(DRIVER.email);
      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
  });
});

describe("SignupScreen: routes", () => {
  it("Já tenho conta goes to the login with nothing to go back to", async () => {
    await openSignup();
    await fireEvent.press(screen.getByText("Já tenho conta"));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(router.canGoBack()).toBe(false);
  });

  it("signed in, /signup goes to the home", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/signup" });
    expect(screen).toHavePathname("/");
    expect(screen.queryByRole("button", { name: "Criar conta" })).toBeNull();
  });
});

/** A navigation call from the test, settled inside `act`. */
async function fromRouter(action: () => void): Promise<void> {
  await act(async () => {
    action();
  });
  await flush();
}
