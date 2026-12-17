import { render, screen } from "@testing-library/react-native";
import { colors } from "@/theme";
import { SubmitButton } from "./submit-button";

describe("SubmitButton", () => {
  it("the tint color by default", async () => {
    await render(<SubmitButton label="Entrar" busyLabel="Entrando…" onPress={() => {}} />);
    expect(screen.getByRole("button", { name: "Entrar" })).toHaveStyle({
      backgroundColor: colors.tint,
    });
  });

  it("destructive: the danger color (plan 0018)", async () => {
    await render(
      <SubmitButton label="Excluir conta" busyLabel="Excluindo…" destructive onPress={() => {}} />,
    );
    const button = screen.getByRole("button", { name: "Excluir conta" });
    expect(button).toHaveStyle({ backgroundColor: colors.danger });
    expect(button).not.toHaveStyle({ backgroundColor: colors.tint });
  });
});
