import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { AccessibilityInfo, StyleSheet, TextInput, type ViewStyle } from "react-native";
import {
  advance,
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";

const HOME = /Tem um código de carga\?/;
const SIGNUP = "POST /auth/signup";
const TERMS_LABEL = "Li e aceito os termos de uso e a política de privacidade";
const TERMS_TEXT =
  "Rascunho não revisado por advogado. O texto ainda vai mudar antes do lançamento.";
const ROLE_ERROR = "Escolha o tipo de conta.";
const TERMS_ERROR = "Para criar a conta, aceite os termos.";
const ROLE_NOTE = "Uma conta tem um tipo só. Para usar os dois, crie outra conta com outro e-mail.";
const DRIVER_NAME_LABEL = "Seu primeiro nome";
const SHIPPER_NAME_LABEL = "Nome da empresa";
const DRIVER_NAME_HELP = "O embarcador da carga vê só este nome.";
const SHIPPER_NAME_HELP = "Aparece no topo do site e para o motorista da carga.";

async function openSignup() {
  const t = createTestStore();
  const result = await renderWithAuth(t.store, { initialUrl: "/signup" });
  return { ...t, result };
}

const button = () => screen.getByRole("button", { name: /^(Criar conta|Criando conta…)$/ });
const shipperCard = () => screen.getByRole("radio", { name: /^Sou embarcador/ });
const driverCard = () => screen.getByRole("radio", { name: /^Sou motorista/ });
const termsBox = () => screen.getByRole("checkbox", { name: TERMS_LABEL });

async function fillName(name: string, label = DRIVER_NAME_LABEL) {
  await fireEvent.changeText(screen.getByLabelText(label), name);
}

async function fill(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText("E-mail"), email);
  await fireEvent.changeText(screen.getByLabelText("Senha"), password);
}

/** A complete, valid form as a driver. */
async function fillAll(email = "ana@example.com", password = "segredo-123", name = "Ricardo") {
  await fireEvent.press(driverCard());
  await fillName(name);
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
  it("AC-03.1 account type is one radiogroup with the two cards and their texts; none chosen at first; a tap chooses one, and a second tap keeps it", async () => {
    await openSignup();
    expect(screen.getByLabelText("Tipo de conta").props.accessibilityRole).toBe("radiogroup");
    expect(screen.getByText("Sou embarcador")).toBeOnTheScreen();
    expect(screen.getByText("Mando cargas e acompanho pelo site")).toBeOnTheScreen();
    expect(screen.getByText("Sou motorista")).toBeOnTheScreen();
    expect(screen.getByText("Transporto e uso o app no celular")).toBeOnTheScreen();
    expect(shipperCard()).not.toBeChecked();
    expect(driverCard()).not.toBeChecked();
    expect(screen.getByText(ROLE_NOTE)).toBeOnTheScreen();
    await fireEvent.press(driverCard());
    expect(driverCard()).toBeChecked();
    expect(shipperCard()).not.toBeChecked();
    await fireEvent.press(driverCard());
    expect(driverCard()).toBeChecked();
  });

  it("changing the account type clears the typed name", async () => {
    await openSignup();
    await fireEvent.press(driverCard());
    await fillName("Ana");
    expect(screen.getByLabelText(DRIVER_NAME_LABEL)).toHaveDisplayValue("Ana");
    await fireEvent.press(shipperCard());
    expect(screen.getByLabelText(SHIPPER_NAME_LABEL)).toHaveDisplayValue("");
    await fireEvent.press(shipperCard());
    await fireEvent.press(driverCard());
    expect(screen.getByLabelText(DRIVER_NAME_LABEL)).toHaveDisplayValue("");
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
    expect(screen.getByText("A senha precisa ter pelo menos 10 caracteres.")).toBeOnTheScreen();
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
    await fillName("Ricardo");
    await fill("ana", "curta");
    await pressCreate();
    expect(focusedLabels(focus)).toEqual(["E-mail"]);
    await fireEvent.changeText(screen.getByLabelText("E-mail"), "ana@example.com");
    await pressCreate();
    expect(focusedLabels(focus)).toEqual(["E-mail", "Senha"]);
    expect(announce).not.toHaveBeenCalled();
  });

  it("AC-03.1 the name is required: without it the text shows under the field and nothing is sent", async () => {
    const { http } = await openSignup();
    await fireEvent.press(driverCard());
    await fill("ana@example.com", "segredo-123");
    await fireEvent.press(termsBox());
    await pressCreate();
    expect(screen.getByText("Digite o seu primeiro nome.")).toBeOnTheScreen();
    expect(screen.getByLabelText(DRIVER_NAME_LABEL).props.accessibilityHint).toBe(
      "Digite o seu primeiro nome.",
    );
    expect(http.calls).toHaveLength(0);
  });

  it("AC-03.1 shipper without the company name: its own text and nothing sent", async () => {
    const { http } = await openSignup();
    await fireEvent.press(shipperCard());
    await fill("ana@example.com", "segredo-123");
    await fireEvent.press(termsBox());
    await pressCreate();
    expect(screen.getByText("Digite o nome da empresa.")).toBeOnTheScreen();
    expect(screen.getByLabelText(SHIPPER_NAME_LABEL).props.accessibilityHint).toBe(
      "Digite o nome da empresa.",
    );
    expect(http.calls).toHaveLength(0);
  });

  it("AC-03.1 a name of only spaces is refused before sending", async () => {
    const { http } = await openSignup();
    await fireEvent.press(driverCard());
    await fillName("   ");
    await fill("ana@example.com", "segredo-123");
    await fireEvent.press(termsBox());
    await pressCreate();
    expect(screen.getByText("Digite o seu primeiro nome.")).toBeOnTheScreen();
    expect(http.calls).toHaveLength(0);
  });

  it("AC-03.1 the name label and help follow the chosen type", async () => {
    await openSignup();
    await fireEvent.press(driverCard());
    expect(screen.getByLabelText(DRIVER_NAME_LABEL)).toBeOnTheScreen();
    expect(screen.getByText(DRIVER_NAME_LABEL)).toBeOnTheScreen();
    expect(screen.getByText(DRIVER_NAME_HELP)).toBeOnTheScreen();
    expect(screen.getByLabelText(DRIVER_NAME_LABEL).props.accessibilityHint).toBe(DRIVER_NAME_HELP);
    await fireEvent.press(shipperCard());
    expect(screen.queryByLabelText(DRIVER_NAME_LABEL)).toBeNull();
    expect(screen.getByLabelText(SHIPPER_NAME_LABEL)).toBeOnTheScreen();
    expect(screen.getByText(SHIPPER_NAME_LABEL)).toBeOnTheScreen();
    expect(screen.getByText(SHIPPER_NAME_HELP)).toBeOnTheScreen();
    expect(screen.getByLabelText(SHIPPER_NAME_LABEL).props.accessibilityHint).toBe(
      SHIPPER_NAME_HELP,
    );
  });

  it("AC-03.7 the password help is Pelo menos 10 caracteres; a 9-character password shows the minimum and sends nothing", async () => {
    const { http } = await openSignup();
    expect(screen.getByText("Pelo menos 10 caracteres")).toBeOnTheScreen();
    expect(screen.getByLabelText("Senha").props.accessibilityHint).toBe("Pelo menos 10 caracteres");
    await fireEvent.press(driverCard());
    await fillName("Ricardo");
    await fill("ana@example.com", "123456789");
    await fireEvent.press(termsBox());
    await pressCreate();
    expect(screen.getByText("A senha precisa ter pelo menos 10 caracteres.")).toBeOnTheScreen();
    expect(http.calls).toHaveLength(0);
  });

  it("only the terms missing: only their text, announced, nothing sent", async () => {
    const { http } = await openSignup();
    await fireEvent.press(driverCard());
    await fillName("Ricardo");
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
  it("AC-03.1 posts the normalized name with email, password, role and terms, stores the session and shows the home of the role", async () => {
    const { http, session } = await openSignup();
    http.script(SIGNUP, { status: 201, body: DRIVER_SESSION });
    await fillAll("  Ana@Example.COM ", "segredo-123", "  Ricardo  ");
    await pressCreate();
    expect(http.callsTo(SIGNUP)).toHaveLength(1);
    expect(http.callsTo(SIGNUP)[0]?.route).toBe(SIGNUP);
    expect(JSON.parse(http.callsTo(SIGNUP)[0]?.init.body ?? "")).toEqual({
      name: "Ricardo",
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

describe("SignupScreen: name length (AC-03.10)", () => {
  const TOO_LONG = "O nome pode ter até 60 caracteres.";

  it.each<[string, string, () => ReturnType<typeof driverCard>, string]>([
    ["driver", DRIVER_NAME_LABEL, driverCard, "Digite o seu primeiro nome."],
    ["shipper", SHIPPER_NAME_LABEL, shipperCard, "Digite o nome da empresa."],
  ])(
    "AC-03.10 %s: 61 code points shows the limit text and sends nothing; empty keeps its own text; no maxLength",
    async (_role, label, card, emptyText) => {
      const { http } = await openSignup();
      await fireEvent.press(card());
      const input = () => screen.getByLabelText(label);
      expect(input().props.maxLength).toBeUndefined();
      await fillName("a".repeat(61), label);
      await fill("ana@example.com", "segredo-123");
      await fireEvent.press(termsBox());
      await pressCreate();
      expect(screen.getByText(TOO_LONG)).toBeOnTheScreen();
      expect(input().props.accessibilityHint).toBe(TOO_LONG);
      expect(http.calls).toHaveLength(0);

      await fireEvent.changeText(input(), "");
      await pressCreate();
      expect(screen.getByText(emptyText)).toBeOnTheScreen();
      expect(http.calls).toHaveLength(0);
    },
  );
});

describe("SignupScreen: touch targets (AC-03.10)", () => {
  const minHeight = (name: string): number => {
    const link = screen.getByRole("link", { name });
    const value = StyleSheet.flatten(link.props.style as ViewStyle)?.minHeight;
    return typeof value === "number" ? value : 0;
  };

  it("AC-03.10 Ler os termos and Já tenho conta links have at least 48 px tall pressable areas", async () => {
    await openSignup();
    expect(minHeight("Ler os termos")).toBeGreaterThanOrEqual(48);
    expect(minHeight("Já tenho conta")).toBeGreaterThanOrEqual(48);
  });

  it("AC-03.10 after email_taken, Ir para o login and Esqueci a senha links have at least 48 px tall pressable areas", async () => {
    const { http } = await openSignup();
    http.script(SIGNUP, { status: 409, body: { code: "email_taken" } });
    await fillAll();
    await pressCreate();
    expect(minHeight("Ir para o login")).toBeGreaterThanOrEqual(48);
    expect(minHeight("Esqueci a senha")).toBeGreaterThanOrEqual(48);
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
  it("AC-03.1/AC-03.7 autofill hints follow the type and the password; the length help and the password locks of plan 0010", async () => {
    await openSignup();
    await fireEvent.press(driverCard());
    const driverName = screen.getByLabelText(DRIVER_NAME_LABEL);
    expect(driverName.props.autoComplete).toBe("given-name");
    expect(driverName.props.textContentType).toBe("givenName");
    expect(driverName.props.autoCapitalize).toBe("words");
    expect(driverName.props.autoCorrect).toBe(false);
    await fireEvent.press(shipperCard());
    const shipperName = screen.getByLabelText(SHIPPER_NAME_LABEL);
    expect(shipperName.props.autoComplete).toBe("organization");
    expect(shipperName.props.textContentType).toBe("organizationName");
    expect(shipperName.props.autoCapitalize).toBe("words");
    expect(shipperName.props.autoCorrect).toBe(false);
    const email = screen.getByLabelText("E-mail");
    expect(email.props.autoComplete).toBe("username");
    expect(email.props.textContentType).toBe("username");
    expect(email.props.keyboardType).toBe("email-address");
    const password = screen.getByLabelText("Senha");
    expect(password.props.autoComplete).toBe("new-password");
    expect(password.props.textContentType).toBe("newPassword");
    expect(password.props.passwordRules).toBe("minlength: 10; maxlength: 128;");
    expect(password.props.accessibilityHint).toBe("Pelo menos 10 caracteres");
    expect(screen.getByText("Pelo menos 10 caracteres")).toBeOnTheScreen();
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
