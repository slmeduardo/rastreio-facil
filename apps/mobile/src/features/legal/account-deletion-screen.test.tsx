import { fireEvent, screen } from "expo-router/testing-library";
import {
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import {
  ACCOUNT_DELETION_TITLE,
  SIGNED_IN_LABEL,
  SIGNED_OUT_LABEL,
} from "./account-deletion-screen";
import { ACCOUNT_DELETION_TEXT } from "./terms-content";

const LOGIN = "POST /auth/login";
const HOME = /Tem um código de carga\?/;

describe("AccountDeletionScreen (part 19)", () => {
  it("AC-19.1 signed out: shows the page and opens /login?next=delete-account", async () => {
    const { store } = createTestStore();
    await renderWithAuth(store, { initialUrl: "/account-deletion" });
    expect(screen).toHavePathname("/account-deletion");
    expect(screen.getByRole("header", { name: ACCOUNT_DELETION_TITLE })).toBeOnTheScreen();
    expect(screen.getByText(/Conta → Excluir conta/)).toBeOnTheScreen();
    expect(screen.getByText(/No site/)).toBeOnTheScreen();
    expect(screen.getByText(ACCOUNT_DELETION_TEXT.erased)).toBeOnTheScreen();
    expect(screen.getByText(ACCOUNT_DELETION_TEXT.kept)).toBeOnTheScreen();
    expect(screen.getByText(/Esqueci a senha/)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("link", { name: SIGNED_OUT_LABEL }));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen).toHaveSearchParams({ next: "delete-account" });
  });

  it("AC-19.2 signed out: login lands on Excluir conta over the home and Voltar goes home", async () => {
    const { store, http } = createTestStore();
    await renderWithAuth(store, { initialUrl: "/login?next=delete-account" });
    http.script(LOGIN, { status: 200, body: DRIVER_SESSION });
    await fireEvent.changeText(screen.getByLabelText("E-mail"), DRIVER.email);
    await fireEvent.changeText(screen.getByLabelText("Senha"), "segredo-123");
    await fireEvent.press(screen.getByRole("button", { name: /^(Entrar|Entrando…)$/ }));
    await flush();
    await flush();
    expect(screen).toHavePathname("/delete-account");
    expect(screen.getByRole("header", { name: "Excluir conta" })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
  });

  it("AC-19.4 signed in: the button opens /delete-account directly", async () => {
    const { store } = createTestStore({ session: SHIPPER_SESSION });
    await renderWithAuth(store, { initialUrl: "/account-deletion" });
    expect(screen.getByRole("header", { name: ACCOUNT_DELETION_TITLE })).toBeOnTheScreen();
    expect(screen.queryByText(SIGNED_OUT_LABEL)).toBeNull();
    await fireEvent.press(screen.getByRole("link", { name: SIGNED_IN_LABEL }));
    await flush();
    expect(screen).toHavePathname("/delete-account");
    expect(screen.getByRole("header", { name: "Excluir conta" })).toBeOnTheScreen();
  });
});
