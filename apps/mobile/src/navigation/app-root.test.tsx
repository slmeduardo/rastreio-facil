import { fireEvent, screen } from "expo-router/testing-library";
import { useState } from "react";
import { TextInput } from "react-native";
import {
  createTestStore,
  DRIVER,
  DRIVER_SESSION,
  fromOutside,
  renderWithAuth,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";

const HOME = /Conclua a carga e receba/;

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
  const [text, setText] = useState("");
  return <TextInput accessibilityLabel="Rascunho" value={text} onChangeText={setText} />;
}

describe("one mount per account (finding 1)", () => {
  async function withDraft() {
    const t = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(t.store, { initialUrl: "/draft", routes: { "(app)/draft": Draft } });
    expect(screen).toHavePathname("/draft");
    await fireEvent.changeText(screen.getByLabelText("Rascunho"), "carga de A");
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
    return t;
  }

  it("signing in as another account mounts the signed-in area again", async () => {
    const { store } = await withDraft();
    await fromOutside(() => store.signIn(SHIPPER_SESSION));
    // The components are mounted again, so A's local state is gone. The navigation state is not:
    // the new Stack restores the route A had open. Resetting it is required in plan 0011.
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("");
    expect(screen).toHavePathname("/draft");
  });

  it("signing in again with the same account keeps the state", async () => {
    const { store } = await withDraft();
    await fromOutside(() => store.signIn({ token: "C".repeat(43), user: DRIVER }));
    expect(screen.getByLabelText("Rascunho")).toHaveDisplayValue("carga de A");
  });
});
