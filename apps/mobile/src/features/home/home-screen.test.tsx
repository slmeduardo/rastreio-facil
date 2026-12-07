import type { AuthResponse } from "@rastreio/shared";
import { act } from "@testing-library/react-native";
import { router } from "expo-router";
import { fireEvent, screen } from "expo-router/testing-library";
import {
  createTestStore,
  DRIVER_SESSION,
  flush,
  renderWithAuth,
  SHIPPER_SESSION,
} from "@/test/render-with-auth";
import { HomeContent } from "./home-screen";

describe("HomeContent by role and device (rule 1)", () => {
  it.each<[string, AuthResponse, string, RegExp]>([
    ["driver, native", DRIVER_SESSION, "ios", /Conclua a carga e receba R\$\s7,00/],
    ["shipper, web", SHIPPER_SESSION, "web", /^Em breve: criar uma carga\.$/],
    ["driver, web", DRIVER_SESSION, "web", /^O rastreio funciona no app do celular\.$/],
    ["shipper, native", SHIPPER_SESSION, "android", /^As telas do embarcador ficam no site\.$/],
  ])("%s", async (_label, session, platform, text) => {
    const { store } = createTestStore({ session });
    await renderWithAuth(store, {
      initialUrl: "/home-probe",
      routes: { "(app)/home-probe": () => <HomeContent user={session.user} platform={platform} /> },
    });
    expect(screen.getByText(text)).toBeOnTheScreen();
    expect(screen.getByText(`Você entrou como ${session.user.email}`)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Sair" })).toBeOnTheScreen();
  });

  it("the native driver also sees what comes next", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    expect(screen.getByText("Em breve: colar o código da carga.")).toBeOnTheScreen();
  });
});

describe("Minha conta (plan 0017)", () => {
  it.each<[string, AuthResponse]>([
    ["driver", DRIVER_SESSION],
    ["shipper", SHIPPER_SESSION],
  ])("%s: the link opens /account, and back returns to the home", async (_label, session) => {
    const { store } = createTestStore({ session });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByText("Minha conta"));
    await flush();
    expect(screen).toHavePathname("/account");
    expect(screen.getByText("Tipo de conta")).toBeOnTheScreen();
    await act(async () => {
      router.back();
    });
    await flush();
    expect(screen).toHavePathname("/");
    expect(screen.getByText(`Você entrou como ${session.user.email}`)).toBeOnTheScreen();
  });
});

describe("Sair", () => {
  it("goes back to the login, clears the device, then sends the logout", async () => {
    const { store, session, owner, http } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("button", { name: "Sair" }));
    await flush();
    expect(screen).toHavePathname("/login");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(session.current()).toBeNull();
    expect(owner.current()).toBeNull();
    const logout = http.callsTo("POST /auth/logout");
    expect(logout).toHaveLength(1);
    expect(logout[0]?.init.headers.Authorization).toBe(`Bearer ${DRIVER_SESSION.token}`);
  });

  it("a session cleaner that fails twice → the login with the notice", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { store, session } = createTestStore({ session: DRIVER_SESSION });
      await renderWithAuth(store, { initialUrl: "/" });
      session.storage.failClear = 2;
      await fireEvent.press(screen.getByRole("button", { name: "Sair" }));
      await flush();
      expect(screen).toHavePathname("/login");
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Não foi possível apagar a sessão deste aparelho. Feche o app e abra de novo.",
      );
    } finally {
      warn.mockRestore();
    }
  });
});
