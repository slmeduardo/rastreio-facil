import { type Href, router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { useState } from "react";
import { TextInput } from "react-native";
import { useAuth } from "@/features/auth/auth-context";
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

const HOME = /Conclua a carga e receba/;
const SHIPPER_HOME = "As telas do embarcador ficam no site.";
const TERMS_TEXT =
  "Os termos de uso e a política de privacidade serão publicados antes do lançamento.";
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
});
