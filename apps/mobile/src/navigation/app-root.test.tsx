import { type Href, router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import { useState } from "react";
import { TextInput } from "react-native";
import { useAuth } from "@/features/auth/auth-context";
import {
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  fromOutside,
  renderWithAuth,
  SHIPPER,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";

const HOME = /Conclua a carga e receba/;
const SHIPPER_HOME = "As telas do embarcador ficam no site.";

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
