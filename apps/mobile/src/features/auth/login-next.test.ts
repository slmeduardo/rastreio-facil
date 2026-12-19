import { fireEvent, screen } from "expo-router/testing-library";
import {
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";
import { LOGIN_NEXT, parseLoginNext } from "./login-next";
import {
  clearPendingLoginNext,
  consumePendingLoginNext,
  setPendingLoginNext,
} from "./login-next-pending";

const LOGIN = "POST /auth/login";
const SIGNUP = "POST /auth/signup";
const HOME = /Tem um código de carga\?/;

describe("login-next (AC-19.3)", () => {
  it("the closed list has only delete-account and maps it to /delete-account", () => {
    expect(LOGIN_NEXT).toEqual({ "delete-account": "/delete-account" });
    expect(parseLoginNext("delete-account")).toBe("delete-account");
  });

  it.each([
    "https://exemplo.com",
    "/admin",
    "/delete-account",
    "",
    "DELETE-ACCOUNT",
    "toString",
    "__proto__",
    undefined,
    null,
    1,
    true,
    ["delete-account"],
    { next: "delete-account" },
  ])("AC-19.3 ignores %p", (value) => {
    expect(parseLoginNext(value)).toBeNull();
  });
});

describe("login-next pending intent", () => {
  afterEach(() => {
    clearPendingLoginNext();
  });

  it("is consumed once for the account that signed in", () => {
    setPendingLoginNext("delete-account", "driver-1");
    expect(consumePendingLoginNext("driver-1")).toBe("delete-account");
    expect(consumePendingLoginNext("driver-1")).toBeNull();
  });

  it("never survives to another account and is cleared by clearPendingLoginNext", () => {
    setPendingLoginNext("delete-account", "driver-1");
    expect(consumePendingLoginNext("shipper-2")).toBeNull();
    expect(consumePendingLoginNext("driver-1")).toBeNull();

    setPendingLoginNext("delete-account", "driver-1");
    clearPendingLoginNext();
    expect(consumePendingLoginNext("driver-1")).toBeNull();
  });
});

async function openLogin(url: string) {
  const t = createTestStore();
  await renderWithAuth(t.store, { initialUrl: url });
  return t;
}

async function signIn(email: string, password: string) {
  await fireEvent.changeText(screen.getByLabelText("E-mail"), email);
  await fireEvent.changeText(screen.getByLabelText("Senha"), password);
  await fireEvent.press(screen.getByRole("button", { name: /^(Entrar|Entrando…)$/ }));
  await flush();
}

describe("AC-19.3 — unknown next is ignored and login goes to the home", () => {
  it.each(["/login?next=https://exemplo.com", "/login?next=/admin", "/login?next="])(
    "AC-19.3 %s lands on the home after signing in",
    async (url) => {
      const { http } = await openLogin(url);
      http.script(LOGIN, { status: 200, body: DRIVER_SESSION });
      await signIn(DRIVER.email, "segredo-123");
      expect(screen).toHavePathname("/");
      expect(screen.getByText(HOME)).toBeOnTheScreen();
      expect(screen.queryByRole("header", { name: "Excluir conta" })).toBeNull();
    },
  );
});

describe("only the login reads next (AC-19.3)", () => {
  it("signup with ?next=delete-account lands on the home as usual", async () => {
    const t = createTestStore();
    await renderWithAuth(t.store, { initialUrl: "/signup?next=delete-account" });
    t.http.script(SIGNUP, { status: 201, body: DRIVER_SESSION });
    await fireEvent.press(screen.getByRole("radio", { name: /^Sou motorista/ }));
    await fireEvent.changeText(screen.getByLabelText("Seu primeiro nome"), "Ricardo");
    await fireEvent.changeText(screen.getByLabelText("E-mail"), "ana@example.com");
    await fireEvent.changeText(screen.getByLabelText("Senha"), "segredo-123");
    await fireEvent.press(
      screen.getByRole("checkbox", {
        name: "Li e aceito os termos de uso e a política de privacidade",
      }),
    );
    await fireEvent.press(screen.getByRole("button", { name: /^(Criar conta|Criando conta…)$/ }));
    await flush();
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: "Excluir conta" })).toBeNull();
  });
});
