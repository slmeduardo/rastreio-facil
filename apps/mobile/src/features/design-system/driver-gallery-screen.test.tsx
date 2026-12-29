import { screen } from "expo-router/testing-library";
import { createTestStore, DRIVER_SESSION, flush, renderWithAuth } from "@/test/render-with-auth";

jest.mock("expo-camera", () => {
  const React = jest.requireActual<typeof import("react")>("react");
  const { View } = jest.requireActual<typeof import("react-native")>("react-native");
  const CameraView = React.forwardRef(function MockCameraView() {
    return React.createElement(View, { testID: "camera-preview" });
  });
  return {
    CameraView,
    useCameraPermissions: () => [{ granted: true }, jest.fn(async () => ({ granted: true }))],
  };
});

describe("Driver gallery (dev only)", () => {
  it("renders every section with captions and synthetic screen texts", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/driver-gallery" });
    await flush();

    expect(screen.getByText("Galeria do motorista")).toBeOnTheScreen();
    expect(
      screen.getByText("Início sem carga: código vazio e carteira com R$ 7,00 disponível"),
    ).toBeOnTheScreen();
    expect(screen.getByText("Todos os resultados de carga em uma lista")).toBeOnTheScreen();
    expect(
      screen.getByText("Diálogo de saque aberto: saque, sem taxa e valor a receber"),
    ).toBeOnTheScreen();
    expect(
      screen.getByText("Carteira com prêmio em análise e a data de liberação automática"),
    ).toBeOnTheScreen();

    expect(screen.getByText(/Código não encontrado ou já usado/)).toBeOnTheScreen();
    expect(screen.getByText("Carga encontrada")).toBeOnTheScreen();
    expect(screen.getByText("Iniciar rastreio agora")).toBeOnTheScreen();
    expect(screen.getByText("Rastreio desligado neste celular")).toBeOnTheScreen();
    expect(screen.getAllByText("Rastreio ligado").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Entregou? Envie o canhoto.").length).toBeGreaterThan(0);
    expect(screen.getByText("Você recebe")).toBeOnTheScreen();
    expect(screen.getAllByText("Sem taxa").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Em análise até 23/12").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/R\$\s7,00/).length).toBeGreaterThan(0);
  });

  it("?only= renders a single frame without the gallery header", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/driver-gallery?only=wallet" });
    await flush();

    expect(screen.queryByText("Galeria do motorista")).toBeNull();
    expect(screen.getByText("Disponível para saque")).toBeOnTheScreen();
    expect(screen.getByText(/Movimentos/)).toBeOnTheScreen();
  });

  it("?only=wallet-held shows the held reward frame", async () => {
    const { store } = createTestStore({ session: DRIVER_SESSION });
    await renderWithAuth(store, { initialUrl: "/driver-gallery?only=wallet-held" });
    await flush();

    expect(screen.getByText("Em análise até 23/12")).toBeOnTheScreen();
    expect(screen.getByText("Liberado nessa data se não houver decisão.")).toBeOnTheScreen();
  });
});
