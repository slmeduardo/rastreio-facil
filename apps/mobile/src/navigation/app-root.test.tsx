import { RESET_PASSWORD_PATH, VERIFY_EMAIL_PATH } from "@rastreio/shared";
import { type Href, router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { useState } from "react";
import { TextInput } from "react-native";
import { useAuth } from "@/features/auth/auth-context";
import { noLinkMessage } from "@/links/link-messages";
import { linkTokens } from "@/links/link-token";
import { captureLink } from "@/test/link-capture";
import {
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  flush,
  fromOutside,
  renderWithAuth,
  SHIPPER,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { RESET_PASSWORD_ROUTE, VERIFY_EMAIL_ROUTE } from "./route-names";

const HOME = /Conclua a carga e receba/;
const SHIPPER_HOME = "As telas do embarcador ficam no site.";
const TERMS_TEXT =
  "Rascunho não revisado por advogado. O texto ainda vai mudar antes do lançamento.";
const EXIT = "Ir para o início";

describe("AppRoot guards", () => {
  it("signed out, / goes to the login", async () => {
    const { store } = createTestStore();
    await renderWithAuth(store, { initialUrl: "/" });
    expect(screen).toHavePathname("/login");
    expect(screen.getByLabelText("E-mail")).toBeOnTheScreen();
  });

  it("signed in, /login goes to the home", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/login" });
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
    expect(screen.queryByLabelText("E-mail")).toBeNull();
  });

  it("signIn with the login open goes to the home", async () => {
    const { store } = createTestStore();
    await renderWithAuth(store, { initialUrl: "/login" });
    await fromOutside(() => store.signIn(DRIVER_SESSION));
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
  });

  it("rule 13: signed in, /terms opens (outside both groups) and back returns home", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fromOutside(async () => router.push("/terms"));
    expect(screen).toHavePathname("/terms");
    expect(screen.getByText(TERMS_TEXT)).toBeOnTheScreen();
    // There is a way back: no extra exit.
    expect(screen.queryByText(EXIT)).toBeNull();
    await fromOutside(async () => router.back());
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
  });

  it("/terms opened directly, signed in: the exit goes to the home", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/terms" });
    expect(screen).toHavePathname("/terms");
    expect(router.canGoBack()).toBe(false);
    await fireEvent.press(screen.getByText(EXIT));
    await flush();
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
  });

  it("/terms opened directly, signed out: the exit goes to the login", async () => {
    const { store } = createTestStore();
    await renderWithAuth(store, { initialUrl: "/terms" });
    expect(screen).toHavePathname("/terms");
    expect(router.canGoBack()).toBe(false);
    await fireEvent.press(screen.getByText(EXIT));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen.getByLabelText("E-mail")).toBeOnTheScreen();
  });

  it("endSession with /terms open: the exit shows up and leads to the login with the notice", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fromOutside(async () => router.push("/terms"));
    expect(screen.queryByText(EXIT)).toBeNull();
    await fromOutside(() => store.endSession("session_expired"));
    expect(screen).toHavePathname("/terms");
    await fireEvent.press(screen.getByText(EXIT));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent("Sua sessão terminou. Entre de novo.");
  });

  it("endSession with the home open goes to the login with the notice", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fromOutside(() => store.endSession("session_expired"));
    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent("Sua sessão terminou. Entre de novo.");
  });
});

describe("AC-02.9 — endSession leaves any signed-in screen for the login with the notice", () => {
  const EXPIRED = "Sua sessão terminou. Entre de novo.";

  it("AC-02.9 a driver on the Carteira tab goes to the login with the notice, no tab and nothing of the account", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Carteira" }));
    await flush();
    expect(screen).toHavePathname("/wallet");
    expect(screen.getByRole("header", { name: "Carteira" })).toBeOnTheScreen();

    await fromOutside(() => store.endSession("session_expired"));

    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.queryByRole("header", { name: "Carteira" })).toBeNull();
    expect(screen.queryByText(DRIVER.email, { exact: false })).toBeNull();
  });

  it("AC-02.9 a shipper on the Cargas tab (/history) goes to the login with the notice, no tab and nothing of the account", async () => {
    const { store, http } = createTestStore({ session: SHIPPER_SESSION });
    http.script("GET /loads", { status: 200, body: { loads: [] } });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Cargas" }));
    await flush();
    expect(screen).toHavePathname("/history");
    expect(screen.getByRole("header", { name: "Cargas" })).toBeOnTheScreen();

    await fromOutside(() => store.endSession("session_expired"));

    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.queryByRole("header", { name: "Cargas" })).toBeNull();
    expect(screen.queryByText(SHIPPER.email, { exact: false })).toBeNull();
  });

  it("AC-02.9 with /delete-account above the tabs, endSession goes to the login with the notice and drops that screen", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();
    expect(screen).toHavePathname("/account");
    await fireEvent.press(screen.getByText("Excluir conta"));
    await flush();
    expect(screen).toHavePathname("/delete-account");
    expect(screen.queryAllByRole("tab")).toHaveLength(0);

    await fromOutside(() => store.endSession("session_expired"));

    expect(screen).toHavePathname("/login");
    expect(screen.getByRole("alert")).toHaveTextContent(EXPIRED);
    expect(screen.queryByText("Excluir conta")).toBeNull();
    expect(screen.queryByRole("button", { name: "Voltar" })).toBeNull();
    expect(screen.queryByText(DRIVER.email, { exact: false })).toBeNull();
  });
});

/** A signed-in route with local state: the text typed lives only in the component. */
function Draft() {
  const { state } = useAuth();
  // Every render of the route records the account it was drawn for.
  if (state.status === "signedIn") {
    draftRenders.push(state.user.id);
  }
  const [text, setText] = useState("");
  return <TextInput accessibilityLabel="Rascunho" value={text} onChangeText={setText} />;
}

const draftRenders: string[] = [];
// A test-only route: typedRoutes only knows the routes of src/app.
const DRAFT: Href = "/draft" as string as Href;

describe("one mount and one navigation state per account (edge 1 of plan 0010)", () => {
  beforeEach(() => {
    draftRenders.length = 0;
  });

  async function withDraft() {
    const t = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(t.store, { initialUrl: "/", routes: { "(app)/draft": Draft } });
    await fromOutside(async () => router.push(DRAFT));
    expect(screen).toHavePathname("/draft");
    expect(router.canGoBack()).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Rascunho"), "carga de A");
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
    return t;
  }

  it("signing in as another account starts at / with nothing to go back to", async () => {
    const { store } = await withDraft();
    await fromOutside(() => store.signIn(SHIPPER_SESSION));
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.queryByLabelText("Rascunho")).toBeNull();
    expect(screen.getByText(SHIPPER_HOME)).toBeOnTheScreen();
  });

  it("canary of the RESET: a root route of A above (app) is gone too", async () => {
    // Unmounting the (app) stack alone resets its own routes; only the RESET on the root stack
    // removes /terms. Fails if the router ignores the payload (deviation 1 of plan 0011).
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fromOutside(async () => router.push("/terms"));
    expect(screen).toHavePathname("/terms");
    await fromOutside(() => store.signIn(SHIPPER_SESSION));
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByText(SHIPPER_HOME)).toBeOnTheScreen();
  });

  it("no route of account A is drawn for account B, not even one frame", async () => {
    const { store } = await withDraft();
    expect(draftRenders).toContain(DRIVER.id);
    await fromOutside(() => store.signIn(SHIPPER_SESSION));
    expect(draftRenders).not.toContain(SHIPPER.id);
  });

  it("/account opened directly (anchor), then signIn(B) → B's / with nothing to go back to", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/account" });
    expect(router.canGoBack()).toBe(true);
    await fromOutside(() => store.signIn(SHIPPER_SESSION));
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByText(SHIPPER_HOME)).toBeOnTheScreen();
  });

  it("signing in again with the same account keeps the route and the state", async () => {
    const { store } = await withDraft();
    await fromOutside(() => store.signIn({ token: "C".repeat(43), user: DRIVER }));
    expect(screen).toHavePathname("/draft");
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
  });

  it("refreshUser of the same account keeps the route and the state", async () => {
    const { store, http } = await withDraft();
    http.script("GET /auth/me", {
      status: 200,
      body: { user: { ...DRIVER, emailVerified: true } },
    });
    await fromOutside(() => store.refreshUser());
    expect(store.getState()).toMatchObject({ user: { emailVerified: true } });
    expect(screen).toHavePathname("/draft");
    expect(router.canGoBack()).toBe(true);
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
  });
});

describe("AC-02.3 — account switch resets the tabs", () => {
  it("AC-02.3 account A on Carteira, then B signs in → B's / with Início selected, nothing of A and nothing to go back to", async () => {
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    http.script("GET /driver/load", { status: 200, body: { load: null } });
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.press(screen.getByRole("tab", { name: "Carteira" }));
    await flush();
    expect(screen).toHavePathname("/wallet");
    expect(screen.getByRole("header", { name: "Carteira" })).toBeOnTheScreen();

    await fromOutside(() => store.signIn(SHIPPER_SESSION));

    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(screen.getByRole("header", { name: "Cargas ativas" })).toBeOnTheScreen();
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
    expect(screen.queryByRole("header", { name: "Carteira" })).toBeNull();
    expect(screen.queryByLabelText("Código da carga")).toBeNull();
    expect(screen.queryByText(DRIVER.email, { exact: false })).toBeNull();
  });

  it("AC-02.3 between two drivers: the code typed by A on Início is gone for B", async () => {
    const OTHER_DRIVER = {
      token: "D".repeat(43),
      user: { ...DRIVER, id: "7a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", email: "caio@example.com" },
    };
    const { store, http } = createTestStore({ session: DRIVER_SESSION });
    const noLoad = { status: 200, body: { load: null } };
    http.script("GET /driver/load", noLoad, noLoad, noLoad);
    await renderWithAuth(store, { initialUrl: "/" });

    await fireEvent.changeText(screen.getByLabelText("Código da carga"), "K7PM4QXR9TWD");
    await fireEvent.press(screen.getByRole("tab", { name: "Carteira" }));
    await flush();
    expect(screen).toHavePathname("/wallet");

    await fromOutside(() => store.signIn(OTHER_DRIVER));

    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(screen.getByLabelText("Código da carga")).toHaveDisplayValue("");
    expect(screen.queryByText(DRIVER.email, { exact: false })).toBeNull();
  });
});

describe("another tab (plan 0013)", () => {
  // Rules 2.6 and 13: nothing of an account (nor any session value) reaches a log.
  const LOGS = ["error", "warn", "log"] as const;
  let logSpies: jest.SpyInstance[] = [];

  beforeEach(() => {
    draftRenders.length = 0;
    logSpies = LOGS.map((name) => jest.spyOn(console, name).mockImplementation(() => {}));
  });

  afterEach(() => {
    const logged = logSpies.flatMap((spy) => spy.mock.calls);
    for (const spy of logSpies) {
      spy.mockRestore();
    }
    expect(logged).toEqual([]);
  });

  /** A signed-in tab hearing the other tabs, with `/draft` open and text typed as the driver. */
  async function draftOfDriver() {
    const t = createTestStore({ session: DRIVER_SESSION, tabs: true });
    await renderWithAuth(t.store, { initialUrl: "/", routes: { "(app)/draft": Draft } });
    await fromOutside(async () => router.push(DRAFT));
    await fireEvent.changeText(screen.getByLabelText("Rascunho"), "carga de A");
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
    return t;
  }

  it("the other tab signs in another account → / with nothing of the driver left", async () => {
    const t = await draftOfDriver();
    await fromOutside(async () => {
      await t.owner.storage.write(SHIPPER.id);
      t.session.otherTab.write(SHIPPER_SESSION);
    });
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.queryByLabelText("Rascunho")).toBeNull();
    expect(screen.getByText(SHIPPER_HOME)).toBeOnTheScreen();
    expect(draftRenders).not.toContain(SHIPPER.id);
  });

  it("the other tab signs out → the login, without a notice", async () => {
    const t = await draftOfDriver();
    await fromOutside(async () => t.session.otherTab.clear());
    expect(screen).toHavePathname("/login");
    expect(screen.getByLabelText("E-mail")).toBeOnTheScreen();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("login open, the other tab signs in → the driver's home", async () => {
    const t = createTestStore({ tabs: true });
    await renderWithAuth(t.store, { initialUrl: "/login" });
    await fromOutside(async () => {
      await t.owner.storage.write(DRIVER.id);
      t.session.otherTab.write(DRIVER_SESSION);
    });
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
  });

  it("the same account, now verified in the other tab → /draft and its text stay", async () => {
    const t = await draftOfDriver();
    await fromOutside(async () =>
      t.session.otherTab.write({ ...DRIVER_SESSION, user: { ...DRIVER, emailVerified: true } }),
    );
    expect(t.store.getState()).toMatchObject({ user: { emailVerified: true } });
    expect(screen).toHavePathname("/draft");
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
  });

  it("decision F: the other tab signs in C while this login waits for B → C, then B wins", async () => {
    const t = createTestStore({ tabs: true });
    await renderWithAuth(t.store, { initialUrl: "/login" });
    t.http.script("POST /auth/login", "hold");
    await fireEvent.changeText(screen.getByLabelText("E-mail"), SHIPPER.email);
    await fireEvent.changeText(screen.getByLabelText("Senha"), "segredo-123");
    await fireEvent.press(screen.getByRole("button", { name: "Entrar" }));
    await flush();
    const login = t.http.callsTo("POST /auth/login")[0];
    if (login === undefined) throw new Error("no login request");

    await fromOutside(async () => {
      await t.owner.storage.write(DRIVER.id);
      t.session.otherTab.write(DRIVER_SESSION);
    });
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();

    await fromOutside(async () => login.answer({ status: 200, body: SHIPPER_SESSION }));
    expect(t.store.getState()).toEqual({ status: "signedIn", user: SHIPPER });
    expect(t.session.current()).toEqual(SHIPPER_SESSION);
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByText(SHIPPER_HOME)).toBeOnTheScreen();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  describe("a password change in the other tab: this tab's 401 comes before `storage` (plan 0016)", () => {
    // The API ended every session of the account and the other tab stored the new one; the event
    // of that write is still pending (`notify: false`) when this tab's old token gets a 401.
    const NEW_TOKEN = "N".repeat(43);
    const ME = "GET /auth/me";

    /** Every state this tab goes through, from now on. */
    function recordStates(store: ReturnType<typeof createTestStore>["store"]) {
      const statuses: string[] = [];
      const unsubscribe = store.subscribe(() => statuses.push(store.getState().status));
      return { statuses, unsubscribe };
    }

    it("of A, signed in as A → /draft and its text stay, with the new token", async () => {
      const t = await draftOfDriver();
      const recorded = recordStates(t.store);
      try {
        t.session.otherTab.write({ token: NEW_TOKEN, user: DRIVER }, { notify: false });
        t.http.script(
          ME,
          { status: 401, body: { code: "unauthorized" } },
          { status: 200, body: { user: DRIVER } },
        );
        await fromOutside(() => t.store.refreshUser());
        expect(recorded.statuses).not.toContain("signedOut");
        expect(screen).toHavePathname("/draft");
        expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(t.session.current()?.token).toBe(NEW_TOKEN);
        // The hydration (held, never answered), the 401 with A, the 200 after the adoption.
        expect(t.http.callsTo(ME).map((call) => call.init.headers.Authorization)).toEqual([
          `Bearer ${DRIVER_SESSION.token}`,
          `Bearer ${DRIVER_SESSION.token}`,
          `Bearer ${NEW_TOKEN}`,
        ]);

        // The held answer of the hydration is about the old token: it changes nothing.
        const hydration = t.http.callsTo(ME)[0];
        if (hydration === undefined) throw new Error("no hydration request");
        await fromOutside(async () => hydration.answer({ status: 200, body: { user: DRIVER } }));
        expect(t.session.current()?.token).toBe(NEW_TOKEN);

        // The pending `storage` event finds the same token: nothing changes.
        await fromOutside(async () => t.session.otherTab.notify());
        expect(screen).toHavePathname("/draft");
        expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
        expect(t.session.current()?.token).toBe(NEW_TOKEN);
        expect(recorded.statuses).not.toContain("signedOut");
        expect(t.http.callsTo(ME)).toHaveLength(3);
      } finally {
        recorded.unsubscribe();
      }
    });

    it("of B, who signed in there → B's / with nothing of A drawn for B", async () => {
      const t = await draftOfDriver();
      const recorded = recordStates(t.store);
      try {
        await t.owner.storage.write(SHIPPER.id);
        t.session.otherTab.write({ token: NEW_TOKEN, user: SHIPPER }, { notify: false });
        t.http.script(
          ME,
          { status: 401, body: { code: "unauthorized" } },
          { status: 200, body: { user: SHIPPER } },
        );
        await fromOutside(() => t.store.refreshUser());
        expect(recorded.statuses).not.toContain("signedOut");
        expect(screen).toHavePathname("/");
        expect(router.canGoBack()).toBe(false);
        expect(screen.queryByLabelText("Rascunho")).toBeNull();
        expect(screen.getByText(SHIPPER_HOME)).toBeOnTheScreen();
        expect(draftRenders).not.toContain(SHIPPER.id);
        expect(t.session.current()?.user).toEqual(SHIPPER);
      } finally {
        recorded.unsubscribe();
      }
    });
  });
});

describe("AC-02.8 — links de e-mail com o cabeçalho novo", () => {
  /** The screen title is the heading of the bar (terms has section headings too). */
  function headerWithTitle(title: string) {
    return screen.getByRole("header", { name: title });
  }

  const EMAIL_LINKS = [
    { path: RESET_PASSWORD_PATH, title: "Nova senha" },
    { path: VERIFY_EMAIL_PATH, title: "Confirmar e-mail" },
  ] as const;

  describe.each(EMAIL_LINKS)("$path", ({ path, title }) => {
    it("AC-02.8 opened directly, signed in: header with the title and the exit", async () => {
      const { store } = createTestStore({ session: DRIVER_SESSION });
      await renderWithAuth(store, { initialUrl: path });
      expect(screen).toHavePathname(path);
      expect(headerWithTitle(title)).toBeOnTheScreen();
      expect(screen.getByText(EXIT)).toBeOnTheScreen();
    });

    it("AC-02.8 opened directly, signed out: header with the title and the exit", async () => {
      const { store } = createTestStore();
      await renderWithAuth(store, { initialUrl: path });
      expect(screen).toHavePathname(path);
      expect(headerWithTitle(title)).toBeOnTheScreen();
      expect(screen.getByText(EXIT)).toBeOnTheScreen();
    });
  });

  it("AC-02.8 /terms from /account: header with Voltar, and Voltar returns to the account", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/account" });
    expect(screen).toHavePathname("/account");
    await fromOutside(async () => router.push("/terms"));
    expect(screen).toHavePathname("/terms");
    expect(headerWithTitle("Termos de uso")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Voltar" }));
    await flush();
    expect(screen).toHavePathname("/account");
    expect(screen.getByText("Termos de uso e privacidade")).toBeOnTheScreen();
  });

  it("AC-02.8 /verify-email opened directly signed in: Ir para o início goes to / with Início selected and nothing to go back to", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: VERIFY_EMAIL_PATH });
    expect(screen).toHavePathname(VERIFY_EMAIL_PATH);
    expect(headerWithTitle("Confirmar e-mail")).toBeOnTheScreen();
    expect(router.canGoBack()).toBe(false);

    await fireEvent.press(screen.getByText(EXIT));
    await flush();

    expect(screen).toHavePathname("/");
    expect(screen.getByRole("header", { name: "Início" })).toBeOnTheScreen();
    expect(screen.getAllByRole("tab").map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Início",
      "Carteira",
      "Conta",
    ]);
    expect(screen.getByRole("tab", { name: "Início", selected: true })).toBeOnTheScreen();
    expect(router.canGoBack()).toBe(false);
  });
});

describe("/verify-email (plan 0017)", () => {
  it("the route name is the shared path without the slash", () => {
    expect(`/${VERIFY_EMAIL_ROUTE}`).toBe(VERIFY_EMAIL_PATH);
  });

  // The header is not drawn by `renderRouter` (see /reset-password below): the route opens the
  // real screen, and its title is checked by hand.
  it("opens the screen, not the not-found one", async () => {
    const { store } = createTestStore();
    await renderWithAuth(store, { initialUrl: VERIFY_EMAIL_PATH });
    expect(screen).toHavePathname(VERIFY_EMAIL_PATH);
    expect(screen.getByText(noLinkMessage("ios", VERIFY_EMAIL_PATH))).toBeOnTheScreen();
    await captureLink(VERIFY_EMAIL_PATH, "l".repeat(43));
    expect(screen.getByRole("button", { name: "Confirmar e-mail" })).toBeOnTheScreen();
  });
});

describe("/reset-password (plan 0015)", () => {
  const CONFIRM = "POST /auth/password-reset/confirm";
  const LINK = "l".repeat(43);
  const PASSWORD = "senha-nova-1";
  /** The session of the link's account (B, the shipper) answered by the `200`. */
  const B_SESSION = { token: "S".repeat(43), user: SHIPPER };

  it("the route name is the shared path without the slash", () => {
    expect(`/${RESET_PASSWORD_ROUTE}`).toBe(RESET_PASSWORD_PATH);
  });

  // The native stack header is not drawn by `renderRouter` (no title of /terms either), so the
  // `headerShown` of the route is checked by hand; here, the route opens the real screen.
  it("opens the screen, not the not-found one", async () => {
    const { store } = createTestStore();
    await renderWithAuth(store, { initialUrl: RESET_PASSWORD_PATH });
    expect(screen).toHavePathname(RESET_PASSWORD_PATH);
    // The native jest project is iOS: the phone text of "no link".
    expect(screen.getByText(noLinkMessage("ios", RESET_PASSWORD_PATH))).toBeOnTheScreen();
    await captureLink(RESET_PASSWORD_PATH, LINK);
    expect(screen.getByLabelText("Nova senha")).toBeOnTheScreen();
  });

  /** Signed in as A (the driver) with B's link open, the password typed. */
  async function driverWithLinkOfShipper() {
    await captureLink(RESET_PASSWORD_PATH, LINK);
    const t = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(t.store, { initialUrl: RESET_PASSWORD_PATH });
    await fireEvent.changeText(screen.getByLabelText("Nova senha"), PASSWORD);
    return t;
  }

  it("signed in as A with B's link: the notice masks A; the 200 signs B in and revokes A", async () => {
    const { http, session } = await driverWithLinkOfShipper();
    expect(
      screen.getByText(
        "Você está conectado como a…@example.com. Ao salvar a nova senha, você entra na conta deste link.",
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText("Ao salvar, você sai dos outros aparelhos.")).toBeOnTheScreen();
    expect(screen.queryByText(DRIVER.email, { exact: false })).toBeNull();
    http.script(CONFIRM, { status: 200, body: B_SESSION });
    http.script("POST /auth/logout", { status: 401, body: { code: "unauthorized" } });
    await fireEvent.press(screen.getByRole("button", { name: "Salvar nova senha" }));
    await flush();
    const logout = http.callsTo("POST /auth/logout");
    expect(logout.map((call) => call.init.headers.Authorization)).toEqual([
      `Bearer ${DRIVER_SESSION.token}`,
    ]);
    expect(session.current()).toEqual(B_SESSION);
    expect(screen).toHavePathname("/");
    expect(router.canGoBack()).toBe(false);
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
  });

  it("leaving with the request in flight: A's home, then the 200 moves to B's home", async () => {
    const { http } = await driverWithLinkOfShipper();
    http.script(CONFIRM, "hold");
    await fireEvent.press(screen.getByRole("button", { name: "Salvar nova senha" }));
    await flush();
    const held = http.callsTo(CONFIRM)[0];
    if (held === undefined) throw new Error("no confirm request");
    await fireEvent.press(screen.getByText(EXIT));
    await flush();
    expect(screen).toHavePathname("/");
    expect(screen.getByText(HOME)).toBeOnTheScreen();
    await fromOutside(async () => held.answer({ status: 200, body: B_SESSION }));
    expect(screen).toHavePathname("/");
    expect(screen.getByText(SHIPPER_HOME)).toBeOnTheScreen();
    expect(screen.getByText(`Você entrou como ${SHIPPER.email}`)).toBeOnTheScreen();
    expect(linkTokens.get(RESET_PASSWORD_PATH)).toBeNull();
  });
});
