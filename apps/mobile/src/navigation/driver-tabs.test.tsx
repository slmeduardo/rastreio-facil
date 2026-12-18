import { fireEvent, screen } from "expo-router/testing-library";
import {
  createTestStore,
  DRIVER,
  DRIVER_NAMED,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
} from "@/test/render-with-auth";

describe("AC-02.1 — driver tabs", () => {
  it("AC-02.1 shows Início, Carteira and Conta in a tablist, with Início selected", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });

    expect(screen.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Início",
      "Carteira",
      "Conta",
    ]);
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Carteira", selected: false })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Conta", selected: false })).toBeOnTheScreen();
  });

  it("AC-02.1 tapping Carteira selects it and shows its title", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.press(screen.getByRole("tab", { name: "Carteira" }));
    await flush();

    expect(screen).toHavePathname("/wallet");
    expect(screen.getByRole("tab", { name: "Carteira", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Início", selected: false })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Carteira" })).toBeOnTheScreen();
  });

  it("AC-02.1 keeps the typed code when going to Carteira and back to Início", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    const emptyLoad = { status: 200, body: { load: null } };
    http.script("GET /driver/load", emptyLoad, emptyLoad);
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.changeText(screen.getByLabelText("Código da carga"), "K7PM4QXR9TWD");
    await fireEvent.press(screen.getByRole("tab", { name: "Carteira" }));
    await flush();
    expect(screen).toHavePathname("/wallet");

    await fireEvent.press(screen.getByRole("tab", { name: "Início" }));
    await flush();

    expect(screen).toHavePathname("/");
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(screen.getByLabelText("Código da carga")).toHaveDisplayValue("K7PM 4QXR 9TWD");
  });
});

describe("AC-02.1 — the account on Início (decision 0014)", () => {
  it("AC-02.1 the header of Início shows the whole email, never cut", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });

    const line = screen.getByText(`Você entrou como ${DRIVER.email}`);
    expect(line.props.numberOfLines).toBeUndefined();
  });
});

describe("AC-03.2 — the name in the header and in Minha conta", () => {
  it("AC-03.2 a driver with a name sees Olá, {name} and the full email below on Início", async () => {
    const { store } = createTestStore({
      session: { ...DRIVER_SESSION, user: DRIVER_NAMED },
    });
    await renderWithAuth(store, { initialUrl: "/" });

    // On the phone the driver's Início draws its own header (spec 05): the name is its title and
    // the whole email stays on the screen, right below the code field.
    expect(screen.getByRole("header", { name: "Olá, Ricardo" })).toBeOnTheScreen();
    expect(screen.getByText(`Você entrou como ${DRIVER.email}`)).toBeOnTheScreen();
  });

  it("AC-03.2 a driver without a name still sees Você entrou como {email} on Início", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });

    expect(screen.getByText(`Você entrou como ${DRIVER.email}`)).toBeOnTheScreen();
    expect(screen.queryByText(/^Olá, /)).toBeNull();
  });

  it("AC-03.2 Minha conta shows the name as the header subtitle, not Olá", async () => {
    const { store } = createTestStore({
      session: { ...DRIVER_SESSION, user: DRIVER_NAMED },
    });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();

    expect(screen).toHavePathname("/account");
    expect(screen.getByRole("header", { name: "Conta" })).toBeOnTheScreen();
    // One in the header subtitle, one in the Nome row.
    expect(screen.getAllByText("Ricardo")).toHaveLength(2);
    expect(screen.queryByText("Olá, Ricardo")).toBeNull();
  });

  it("AC-03.2 Minha conta without a name shows the email as the header subtitle", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();

    expect(screen).toHavePathname("/account");
    // One in the header subtitle, one in the E-mail row.
    expect(screen.getAllByText(DRIVER.email)).toHaveLength(2);
    expect(screen.getByText("Adicionar nome")).toBeOnTheScreen();
  });
});

describe("AC-02.2 — screens over the tabs", () => {
  async function openAccountTab() {
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();
    expect(screen).toHavePathname("/account");
  }

  it("AC-02.2 Excluir conta opens over the tabs, with Voltar, and Voltar returns to Conta", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await openAccountTab();

    await fireEvent.press(screen.getByText("Excluir conta"));
    await flush();

    expect(screen).toHavePathname("/delete-account");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen).toHavePathname("/account");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: "Conta", selected: true })).toBeOnTheScreen();
  });

  it("AC-02.2 terms open over the tabs, with Voltar, and Voltar returns to Conta", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await openAccountTab();

    await fireEvent.press(screen.getByText("Termos de uso e privacidade"));
    await flush();

    expect(screen).toHavePathname("/terms");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen).toHavePathname("/account");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: "Conta", selected: true })).toBeOnTheScreen();
  });

  it("AC-02.2 a driver at /history ends at /", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/history" });

    expect(screen).toHavePathname("/");
    expect(screen.getByRole("header", { name: "Início" })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
  });

  it("AC-02.2 /delete-account opened directly: Voltar goes to Conta with the Conta tab selected", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/delete-account" });

    expect(screen).toHavePathname("/delete-account");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Voltar" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();

    expect(screen).toHavePathname("/account");
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("tab", { name: "Conta", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Conta" })).toBeOnTheScreen();
  });
});
