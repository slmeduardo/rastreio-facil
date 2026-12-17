import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import type { ColorValue } from "react-native";
import {
  advance,
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  fromOutside,
  renderWithAuth,
} from "@/test/render-with-auth";
import { colors } from "@/theme";
import { noticeMessage, noticeTone } from "./login-screen";

const HOME = /Conclua a carga e receba/;
const LOGIN = "POST /auth/login";
const STORE_FAILED_TEXT = "Não foi possível guardar a sessão neste aparelho. Tente de novo.";

async function openLogin() {
  const t = createTestStore();
  const result = await renderWithAuth(t.store, { initialUrl: "/login" });
  return { ...t, result };
}

const button = () => screen.getByRole("button", { name: /^(Entrar|Entrando…)$/ });

async function fill(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText("E-mail"), email);
  await fireEvent.changeText(screen.getByLabelText("Senha"), password);
}

async function pressEnter() {
  await fireEvent.press(button());
  await flush();
}

describe("LoginScreen: before sending (rule 11)", () => {
  it("shows the field texts and sends nothing", async () => {
    const { http } = await openLogin();
    await fill("ana", "");
    await pressEnter();
    expect(screen.getByText("Digite um e-mail válido.")).toBeOnTheScreen();
    expect(screen.getByText("Digite a senha.")).toBeOnTheScreen();
    expect(screen.getByLabelText("E-mail").props.accessibilityHint).toBe(
      "Digite um e-mail válido.",
    );
    expect(http.calls).toHaveLength(0);
  });

  it("editing a field clears only that field's error", async () => {
    await openLogin();
    await fill("ana", "");
    await pressEnter();
    await fireEvent.changeText(screen.getByLabelText("E-mail"), "ana@example.com");
    expect(screen.queryByText("Digite um e-mail válido.")).toBeNull();
    expect(screen.getByText("Digite a senha.")).toBeOnTheScreen();
  });
});

describe("LoginScreen: sending", () => {
  it("posts the normalized body, stores the session and shows the home", async () => {
    const { http, session } = await openLogin();
    http.script(LOGIN, { status: 200, body: DRIVER_SESSION });
    await fill("  Ana@Example.COM ", "segredo-123");
    await pressEnter();
    expect(http.callsTo(LOGIN)).toHaveLength(1);
    expect(JSON.parse(http.callsTo(LOGIN)[0]?.init.body ?? "")).toEqual({
      email: "ana@example.com",
      password: "segredo-123",
    });
    expect(session.current()).toEqual(DRIVER_SESSION);
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
  });

  it("one request at a time: two taps with the fetch held send once", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, "hold");
    await fill("ana@example.com", "segredo-123");
    await fireEvent.press(button());
    await fireEvent.press(button());
    await flush();
    expect(http.calls).toHaveLength(1);
    expect(button()).toHaveTextContent("Entrando…");
    expect(button()).toBeBusy();
    expect(button()).toBeDisabled();
    // "go" on the keyboard is blocked too.
    await fireEvent(screen.getByLabelText("Senha"), "submitEditing");
    await flush();
    expect(http.calls).toHaveLength(1);
  });

  it("401 invalid_credentials: the alert, the typed values stay, still on the login", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, { status: 401, body: { code: "invalid_credentials" } });
    await fill("ana@example.com", "errada-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent("E-mail ou senha incorretos.");
    expect(screen.getByLabelText("E-mail")).toHaveDisplayValue("ana@example.com");
    expect(screen.getByLabelText("Senha")).toHaveDisplayValue("errada-123");
    expect(screen).toHavePathname("/login");
    expect(button()).toBeEnabled();
  });

  it("429 with Retry-After 720: off until the wait ends, then the text goes away", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "720" },
    });
    await fill("ana@example.com", "errada-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Muitas tentativas. Tente de novo em 12 minutos.",
    );
    expect(button()).toBeDisabled();
    await advance(719_000);
    expect(button()).toBeDisabled();
    await fireEvent(screen.getByLabelText("Senha"), "submitEditing");
    await advance(1_000);
    expect(button()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(http.calls).toHaveLength(1);
  });

  it("503 with Retry-After 1: off for 1 s and the message stays", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, {
      status: 503,
      body: { code: "service_unavailable" },
      headers: { "Retry-After": "1" },
    });
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    );
    expect(button()).toBeDisabled();
    await advance(1_000);
    expect(button()).toBeEnabled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "O serviço está ocupado. Tente de novo em alguns segundos.",
    );
    expect(http.calls).toHaveLength(1);
  });

  it("no network → the network text", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, "network");
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não foi possível falar com o servidor. Confira a internet e tente de novo.",
    );
  });

  it("400 invalid_body with fields → the text under the field", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, { status: 400, body: { code: "invalid_body", fields: ["email"] } });
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent("Confira os campos destacados.");
    expect(screen.getByText("Digite um e-mail válido.")).toBeOnTheScreen();
  });

  it("a session the device cannot store → the message, still on the login", async () => {
    const { http, session } = await openLogin();
    http.script(LOGIN, { status: 200, body: DRIVER_SESSION });
    session.storage.failWrite = true;
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Não foi possível guardar a sessão neste aparelho. Tente de novo.",
    );
    expect(screen).toHavePathname("/login");
    expect(session.current()).toBeNull();
  });

  it("the store text goes away when the next submit starts (edge 16 of plan 0010)", async () => {
    const { http, session } = await openLogin();
    http.script(LOGIN, { status: 200, body: DRIVER_SESSION }, "hold");
    session.storage.failWrite = true;
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent(STORE_FAILED_TEXT);
    await pressEnter();
    expect(button()).toHaveTextContent("Entrando…");
    expect(screen.queryByText(STORE_FAILED_TEXT)).toBeNull();
    expect(http.calls).toHaveLength(2);
  });
});

describe("LoginScreen: signup link", () => {
  it("Criar conta opens /signup over the login", async () => {
    await openLogin();
    expect(screen.getByText("Ainda não tem conta?")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Criar conta"));
    await flush();
    expect(screen).toHavePathname("/signup");
    expect(router.canGoBack()).toBe(true);
  });
});

describe("LoginScreen: forgot password link (plan 0016)", () => {
  it("opens /forgot-password empty and without params; back returns the login as typed", async () => {
    const { result } = await openLogin();
    await fireEvent.changeText(screen.getByLabelText("E-mail"), DRIVER.email);
    await fireEvent.press(screen.getByText("Esqueci a senha"));
    await flush();
    expect(screen).toHavePathname("/forgot-password");
    expect(screen).toHaveSearchParams({});
    expect(JSON.stringify(result.getRouterState())).not.toContain(DRIVER.email);
    expect(screen.getByLabelText("E-mail")).toHaveDisplayValue("");
    expect(router.canGoBack()).toBe(true);
    await act(async () => {
      router.back();
    });
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen.getByLabelText("E-mail")).toHaveDisplayValue(DRIVER.email);
  });
});

describe("LoginScreen: password managers and the keyboard", () => {
  it("autofill hints; the password is hidden until Mostrar senha", async () => {
    await openLogin();
    const email = screen.getByLabelText("E-mail");
    expect(email.props.autoComplete).toBe("username");
    expect(email.props.textContentType).toBe("username");
    const password = screen.getByLabelText("Senha");
    expect(password.props.autoComplete).toBe("current-password");
    expect(password.props.textContentType).toBe("password");
    expect(password.props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(screen.getByLabelText("Senha").props.secureTextEntry).toBe(false);
    expect(screen.getByRole("button", { name: "Ocultar senha" })).toBeOnTheScreen();
  });

  it("finding 7: hidden or shown, the password is never learned by the keyboard", async () => {
    await openLogin();
    const locks = () => {
      const { autoCorrect, autoCapitalize, spellCheck } = screen.getByLabelText("Senha").props;
      return { autoCorrect, autoCapitalize, spellCheck };
    };
    const off = { autoCorrect: false, autoCapitalize: "none", spellCheck: false };
    expect(locks()).toEqual(off);
    await fireEvent.press(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(locks()).toEqual(off);
  });
});

describe("LoginScreen: rules 2.6 and 13 (finding 14)", () => {
  it("logs nothing and puts nothing in the route, on error and on success", async () => {
    const spies = (["log", "info", "warn", "error"] as const).map((method) =>
      jest.spyOn(console, method),
    );
    try {
      const { http, result } = await openLogin();
      http.script(
        LOGIN,
        { status: 401, body: { code: "invalid_credentials" } },
        { status: 200, body: DRIVER_SESSION },
      );
      await fill(DRIVER.email, "errada-123");
      await pressEnter();
      expect(result.getPathnameWithParams()).toBe("/login");
      expect(result.getSearchParams()).toEqual({});
      await fill(DRIVER.email, "segredo-123");
      await pressEnter();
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

describe("noticeMessage (finding 5)", () => {
  it("session_expired has one text", () => {
    expect(noticeMessage("session_expired", "ios")).toBe("Sua sessão terminou. Entre de novo.");
    expect(noticeMessage("session_expired", "web")).toBe("Sua sessão terminou. Entre de novo.");
  });

  it("logout_incomplete has a native and a web text", () => {
    expect(noticeMessage("logout_incomplete", "ios")).toBe(
      "Não foi possível apagar a sessão deste aparelho. Feche o app e abra de novo.",
    );
    expect(noticeMessage("logout_incomplete", "web")).toBe(
      "Não foi possível apagar a sessão deste aparelho. Feche esta aba e abra o site de novo.",
    );
  });
});

describe("the account_deleted notice (plan 0018)", () => {
  it("one text on both platforms; the info tone only for it", () => {
    expect(noticeMessage("account_deleted", "ios")).toBe("Sua conta foi excluída.");
    expect(noticeMessage("account_deleted", "web")).toBe("Sua conta foi excluída.");
    expect(noticeTone("account_deleted")).toBe("info");
    expect(noticeTone("session_expired")).toBe("error");
    expect(noticeTone("logout_incomplete")).toBe("error");
  });

  it.each<[string, (t: ReturnType<typeof createTestStore>) => Promise<void>, string, ColorValue]>([
    [
      "endDeletedAccount",
      (t) => t.store.endDeletedAccount({ token: DRIVER_SESSION.token, userId: DRIVER.id }),
      "Sua conta foi excluída.",
      colors.label,
    ],
    [
      "endSession(session_expired)",
      (t) => t.store.endSession("session_expired"),
      "Sua sessão terminou. Entre de novo.",
      colors.danger,
    ],
  ])("signed in, then %s → the login with its text and color", async (_name, end, text, color) => {
    const t = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(t.store);
    expect(screen).toHavePathname("/");
    await fromOutside(() => end(t));
    expect(screen).toHavePathname("/login");
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveStyle({ color });
  });
});
