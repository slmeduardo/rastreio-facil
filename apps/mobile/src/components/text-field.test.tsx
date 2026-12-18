import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";
import { TextField } from "./text-field";

describe("TextField with secureToggle", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('Android: the visible password uses keyboardType="visible-password"', async () => {
    jest.replaceProperty(Platform, "OS", "android");
    await render(<TextField label="Senha" secureToggle value="" onChangeText={() => {}} />);
    expect(screen.getByLabelText("Senha").props.keyboardType).toBeUndefined();
    await fireEvent.press(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(screen.getByLabelText("Senha").props.keyboardType).toBe("visible-password");
    await fireEvent.press(screen.getByRole("button", { name: "Ocultar senha" }));
    expect(screen.getByLabelText("Senha").props.keyboardType).toBeUndefined();
  });

  it("iOS: the keyboard type stays the screen's", async () => {
    await render(<TextField label="Senha" secureToggle value="" onChangeText={() => {}} />);
    await fireEvent.press(screen.getByRole("button", { name: "Mostrar senha" }));
    expect(screen.getByLabelText("Senha").props.keyboardType).toBeUndefined();
  });
});

describe("TextField description", () => {
  it("shows the help and reads it in the hint; an error takes the place of both", async () => {
    const view = (error?: string) => (
      <TextField
        label="Senha"
        description="De 10 a 128 caracteres."
        error={error}
        value=""
        onChangeText={() => {}}
      />
    );
    const { rerender } = await render(view());
    expect(screen.getByText("De 10 a 128 caracteres.")).toBeOnTheScreen();
    expect(screen.getByLabelText("Senha").props.accessibilityHint).toBe("De 10 a 128 caracteres.");
    await rerender(view("Confira a senha."));
    expect(screen.queryByText("De 10 a 128 caracteres.")).toBeNull();
    expect(screen.getByText("Confira a senha.")).toBeOnTheScreen();
    expect(screen.getByLabelText("Senha").props.accessibilityHint).toBe("Confira a senha.");
  });
});
