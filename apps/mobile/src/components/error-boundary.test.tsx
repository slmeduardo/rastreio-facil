import { fireEvent, render, screen } from "@testing-library/react-native";
import { ErrorBoundary } from "./error-boundary";

describe("AC-23.8 — Tela de erro", () => {
  it("AC-23.8 shows the fixed message without the error and retries on the button", async () => {
    const retry = jest.fn(async () => {});
    const error = new Error("secret account detail that must not be shown");
    await render(<ErrorBoundary error={error} retry={retry} />);

    expect(screen.getByText("Algo deu errado. Tente de novo.")).toBeOnTheScreen();
    expect(screen.queryByText(/secret account detail/)).toBeNull();
    expect(screen.queryByText(/Error:/)).toBeNull();
    expect(screen.getByRole("button", { name: "Tentar de novo" })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
