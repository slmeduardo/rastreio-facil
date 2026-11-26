import { render, screen } from "@testing-library/react-native";
import { HomeScreen } from "./home-screen";

describe("HomeScreen", () => {
  it("shows the driver reward", async () => {
    await render(<HomeScreen />);

    expect(screen.getByText("Rastreio Fácil")).toBeOnTheScreen();
    expect(screen.getByText(/Conclua a carga e receba R\$\s7,00/)).toBeOnTheScreen();
  });
});
