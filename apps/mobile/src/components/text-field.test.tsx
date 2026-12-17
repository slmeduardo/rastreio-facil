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
