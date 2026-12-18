import {
  fireEvent,
  isHiddenFromAccessibility,
  render,
  screen,
} from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors, palette } from "@/theme";
import { AppBar } from "./app-bar";
import { Button } from "./button";
import { CodeChips, codeGroups } from "./code-chips";
import { ICON_NAMES, Icon } from "./icon";
import { StepBar } from "./step-bar";
import { Totem } from "./totem";

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

describe("Button", () => {
  test("primary is amber with graphite text (one per screen)", async () => {
    await render(<Button label="Pagar R$ 15,15 com Pix" />);
    const button = screen.getByRole("button", { name: "Pagar R$ 15,15 com Pix" });
    expect(button).toHaveStyle({ backgroundColor: colors.accent });
    expect(screen.getByText("Pagar R$ 15,15 com Pix")).toHaveStyle({ color: colors.onAccent });
  });

  test("outline has no fill, for isolated destructive actions", async () => {
    await render(<Button label="Encerrar carga" variant="outline" />);
    expect(screen.getByRole("button", { name: "Encerrar carga" })).toHaveStyle({
      backgroundColor: "transparent",
      borderColor: palette.border,
    });
  });

  test("busy shows the busy label and blocks presses", async () => {
    const onPress = jest.fn();
    await render(<Button label="Pagar" busy busyLabel="Gerando o Pix…" onPress={onPress} />);
    const button = screen.getByRole("button", { name: "Gerando o Pix…" });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe("Totem", () => {
  const items = [
    { value: "152 km", label: "faltam" },
    { value: "18:40", label: "previsão" },
    { value: "—", label: "cobertura", quiet: true },
  ];

  test("reads as one sentence, with the time of the numbers", async () => {
    await render(<Totem title="A caminho de Curitiba" aside="posição de 17:02" items={items} />);
    expect(
      screen.getByLabelText(
        "A caminho de Curitiba. posição de 17:02. faltam: 152 km, previsão: 18:40, cobertura: —",
      ),
    ).toBeOnTheScreen();
  });

  test("live numbers are amber; a quiet one is gray, never an alarm color", async () => {
    await render(<Totem title="Parado desde 21:40" items={items} />);
    expect(screen.getByText("152 km")).toHaveStyle({ color: colors.signal });
    expect(screen.getByText("—")).toHaveStyle({ color: colors.onChromeMuted });
  });
});

describe("StepBar", () => {
  test("announces the current step", async () => {
    await render(<StepBar done={2} running />);
    expect(screen.getByRole("progressbar")).toHaveAccessibleName(
      "Andamento da carga, etapa atual: Em rastreio",
    );
  });

  test("all four done is a finished load", async () => {
    await render(<StepBar done={4} />);
    expect(screen.getByRole("progressbar")).toHaveAccessibleName("Andamento da carga, concluída");
  });
});

describe("Icon", () => {
  test("ICON_NAMES has the five prototype icons", () => {
    expect([...ICON_NAMES].sort()).toEqual(["back", "home", "list", "user", "wallet"]);
  });

  test.each(ICON_NAMES)("%s renders hidden from the accessibility tree", async (name) => {
    const { root } = await render(<Icon name={name} color={colors.onChrome} />);
    expect(root).not.toBeNull();
    expect(isHiddenFromAccessibility(root)).toBe(true);
  });
});

describe("AppBar", () => {
  test("back uses the icon, labeled Voltar, with no arrow text, and calls onBack", async () => {
    const onBack = jest.fn();
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <AppBar title="Termos de uso" onBack={onBack} />
      </SafeAreaProvider>,
    );
    const back = screen.getByRole("button", { name: "Voltar" });
    expect(screen.queryByText("←")).toBeNull();
    await fireEvent.press(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

describe("CodeChips", () => {
  test("groups the code in fours, upper case, spaces ignored", () => {
    expect(codeGroups("k7pm 4qxr9twd")).toEqual(["K7PM", "4QXR", "9TWD"]);
  });

  test("is read letter by letter", async () => {
    await render(<CodeChips code="K7PM4QXR9TWD" />);
    expect(screen.getByLabelText("Código K 7 P M   4 Q X R   9 T W D")).toBeOnTheScreen();
  });
});
