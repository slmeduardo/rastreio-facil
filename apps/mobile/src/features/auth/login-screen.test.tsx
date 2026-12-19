import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { AccessibilityInfo, type ColorValue, StyleSheet, type ViewStyle } from "react-native";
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

const HOME = /Tem um código de carga\?/;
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

describe("LoginScreen: copy and header (AC-03.5)", () => {
  it("AC-03.5 shows the Rastreio Fácil header, its subtitle and the support text", async () => {
    await openLogin();
    expect(screen.getByText(/Rastreio Fácil/)).toBeOnTheScreen();
    expect(screen.getByText(/Rastreio de cargas por código/)).toBeOnTheScreen();
    expect(screen.getByText(/Entre com o seu e-mail e senha\./)).toBeOnTheScreen();
  });
});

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

  it("AC-03.5 401 invalid_credentials: the neutral alert, the typed values stay, still on the login", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, { status: 401, body: { code: "invalid_credentials" } });
    await fill("ana@example.com", "errada-123");
    await pressEnter();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("E-mail ou senha incorretos.");
    expect(alert).not.toHaveTextContent(/não existe|não encontrad|conta/i);
    expect(screen.getByLabelText("E-mail")).toHaveDisplayValue("ana@example.com");
    expect(screen.getByLabelText("Senha")).toHaveDisplayValue("errada-123");
    expect(screen).toHavePathname("/login");
    expect(button()).toBeEnabled();
  });

  it("AC-09.7 403 account_banned: the ban text, still on the login", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, { status: 403, body: { code: "account_banned" } });
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Este acesso está bloqueado. Se acha que é um engano, fale com o suporte.",
    );
    expect(screen).toHavePathname("/login");
    expect(button()).toBeEnabled();
  });

  it("AC-03.5 429 with Retry-After 292: Muitas tentativas counting down, password and Entrar off, only Esqueci a senha visible, then everything is back", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, {
      status: 429,
      body: { code: "too_many_attempts" },
      headers: { "Retry-After": "292" },
    });
    await fill("ana@example.com", "errada-123");
    await pressEnter();
    expect(screen.getByText(/Muitas tentativas/)).toBeOnTheScreen();
    expect(
      screen.getByText(/Espere 4:52 para tentar de novo, ou troque a senha\./),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText("Senha").props.editable).toBe(false);
    expect(button()).toBeDisabled();
    expect(screen.getByText("Esqueci a senha")).toBeOnTheScreen();
    expect(screen.queryByText("Criar conta")).toBeNull();
    expect(screen.queryByText("Ainda não tem conta?")).toBeNull();
    await fireEvent(screen.getByLabelText("Senha"), "submitEditing");
    await flush();
    expect(http.callsTo(LOGIN)).toHaveLength(1);
    await advance(1_000);
    expect(
      screen.getByText(/Espere 4:51 para tentar de novo, ou troque a senha\./),
    ).toBeOnTheScreen();
    expect(button()).toBeDisabled();
    await advance(291_000);
    expect(screen.queryByText(/Muitas tentativas/)).toBeNull();
    expect(screen.queryByText(/Espere \d:\d\d para tentar de novo/)).toBeNull();
    expect(screen.getByLabelText("Senha").props.editable).toBe(true);
    expect(button()).toBeEnabled();
    expect(screen.getByText("Esqueci a senha")).toBeOnTheScreen();
    expect(screen.getByText("Criar conta")).toBeOnTheScreen();
    expect(screen.getByText("Ainda não tem conta?")).toBeOnTheScreen();
    expect(http.callsTo(LOGIN)).toHaveLength(1);
  });

  it("the 429 is announced once with the full wait; the countdown does not re-announce", async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => {});
    try {
      const { http } = await openLogin();
      announce.mockClear();
      http.script(LOGIN, {
        status: 429,
        body: { code: "too_many_attempts" },
        headers: { "Retry-After": "292" },
      });
      await fill("ana@example.com", "errada-123");
      await pressEnter();
      const spoken = "Muitas tentativas. Espere 4:52 para tentar de novo, ou troque a senha.";
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith(spoken);
      await advance(1_000);
      expect(
        screen.getByText("Espere 4:51 para tentar de novo, ou troque a senha."),
      ).toBeOnTheScreen();
      await advance(10_000);
      expect(
        screen.getByText("Espere 4:41 para tentar de novo, ou troque a senha."),
      ).toBeOnTheScreen();
      expect(announce).toHaveBeenCalledTimes(1);
      await advance(281_000);
    } finally {
      announce.mockRestore();
    }
  });

  it("a second 429 after the wait restarts the countdown", async () => {
    const { http } = await openLogin();
    http.script(
      LOGIN,
      {
        status: 429,
        body: { code: "too_many_attempts" },
        headers: { "Retry-After": "2" },
      },
      {
        status: 429,
        body: { code: "too_many_attempts" },
        headers: { "Retry-After": "120" },
      },
    );
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(
      screen.getByText("Espere 0:02 para tentar de novo, ou troque a senha."),
    ).toBeOnTheScreen();
    expect(button()).toBeDisabled();
    await advance(2_000);
    expect(screen.queryByText("Muitas tentativas")).toBeNull();
    expect(button()).toBeEnabled();
    await pressEnter();
    expect(
      screen.getByText("Espere 2:00 para tentar de novo, ou troque a senha."),
    ).toBeOnTheScreen();
    expect(button()).toBeDisabled();
    await advance(1_000);
    expect(
      screen.getByText("Espere 1:59 para tentar de novo, ou troque a senha."),
    ).toBeOnTheScreen();
    await advance(119_000);
    expect(screen.queryByText("Muitas tentativas")).toBeNull();
    expect(button()).toBeEnabled();
    expect(http.callsTo(LOGIN)).toHaveLength(2);
  });

  it("429 without Retry-After starts at 1:00 and releases at 60 s", async () => {
    const { http } = await openLogin();
    http.script(LOGIN, { status: 429, body: { code: "too_many_attempts" } });
    await fill("ana@example.com", "segredo-123");
    await pressEnter();
    expect(
      screen.getByText("Espere 1:00 para tentar de novo, ou troque a senha."),
    ).toBeOnTheScreen();
    expect(button()).toBeDisabled();
    await advance(59_000);
    expect(
      screen.getByText("Espere 0:01 para tentar de novo, ou troque a senha."),
    ).toBeOnTheScreen();
    expect(button()).toBeDisabled();
    await advance(1_000);
    expect(screen.queryByText("Muitas tentativas")).toBeNull();
    expect(button()).toBeEnabled();
    expect(http.callsTo(LOGIN)).toHaveLength(1);
  });

  it("unmounting during the countdown leaves no timer or act warning", async () => {
    const errors = jest.spyOn(console, "error").mockImplementation(() => {});
    const warns = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { http, result } = await openLogin();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      const baseline = jest.getTimerCount();
      http.script(LOGIN, {
        status: 429,
        body: { code: "too_many_attempts" },
        headers: { "Retry-After": "120" },
      });
      await fill("ana@example.com", "segredo-123");
      await pressEnter();
      expect(
        screen.getByText("Espere 2:00 para tentar de novo, ou troque a senha."),
      ).toBeOnTheScreen();
      await act(async () => {
        await result.unmount();
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(120_000);
      });
      expect(jest.getTimerCount()).toBe(baseline);
      expect(errors).not.toHaveBeenCalled();
      expect(warns).not.toHaveBeenCalled();
    } finally {
      errors.mockRestore();
      warns.mockRestore();
    }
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

describe("LoginScreen: touch targets (AC-03.10)", () => {
  it("AC-03.10 Esqueci a senha and Criar conta links have at least 48 px tall pressable areas", async () => {
    await openLogin();
    for (const name of ["Esqueci a senha", "Criar conta"]) {
      const link = screen.getByRole("link", { name });
      const minHeight = StyleSheet.flatten(link.props.style as ViewStyle)?.minHeight;
      expect(typeof minHeight === "number" ? minHeight : 0).toBeGreaterThanOrEqual(48);
    }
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
