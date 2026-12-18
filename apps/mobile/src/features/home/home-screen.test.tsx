import type { AuthResponse } from "@rastreio/shared";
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
    ["driver, native", DRIVER_SESSION, "ios", /Tem um código de carga\?/],
    ["shipper, web", SHIPPER_SESSION, "web", /^Nova carga$/],
    ["driver, web", DRIVER_SESSION, "web", /^O rastreio funciona no app do celular\.$/],
    ["shipper, native", SHIPPER_SESSION, "android", /^As telas do embarcador ficam no site\.$/],
  ])("%s", async (_label, session, platform, text) => {
    const { store } = createTestStore({ session });
    await renderWithAuth(store, {
      initialUrl: "/home-probe",
      routes: { "(app)/home-probe": () => <HomeContent user={session.user} platform={platform} /> },
    });
    expect(screen.getByText(text)).toBeOnTheScreen();
    // On the phone the driver's Início draws its own header (spec 05), with the e-mail and the
    // wallet summary; everywhere else the shared header shows them.
    const ownHeader = session.user.role === "driver" && platform !== "web";
    if (!ownHeader) {
      expect(screen.queryByText(`Você entrou como ${session.user.email}`)).toBeNull();
    }
    expect(screen.queryByRole("button", { name: "Sair da conta" })).toBeNull();
    expect(screen.queryByText("Minha conta")).toBeNull();
    if (session.user.role === "driver" && !ownHeader) {
      expect(screen.queryByText("Carteira")).toBeNull();
    }
  });
});

describe("Conta tab (plan 0017)", () => {
  it.each<[string, AuthResponse]>([
    ["driver", DRIVER_SESSION],
    ["shipper", SHIPPER_SESSION],
  ])(
    "%s: the Conta tab opens /account, and Início returns to the home",
    async (_label, session) => {
      const { store } = createTestStore({ session });
      await renderWithAuth(store, { initialUrl: "/" });
      await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
      await flush();
      expect(screen).toHavePathname("/account");
      expect(screen.getByText("Tipo de conta")).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole("tab", { name: "Início" }));
      await flush();
      expect(screen).toHavePathname("/");
      expect(screen.getByText(`Você entrou como ${session.user.email}`)).toBeOnTheScreen();
    },
  );
});

describe("Sair da conta", () => {
  it("goes back to the login, clears the device, then sends the logout", async () => {
    const { store, session, owner, http } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/" });
    await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
    await flush();
    await fireEvent.press(screen.getByRole("button", { name: "Sair da conta" }));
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
      await fireEvent.press(screen.getByRole("tab", { name: "Conta" }));
      await flush();
      session.storage.failClear = 2;
      await fireEvent.press(screen.getByRole("button", { name: "Sair da conta" }));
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
