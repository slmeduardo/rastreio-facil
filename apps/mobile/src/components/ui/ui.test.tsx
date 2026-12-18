import {
  fireEvent,
  isHiddenFromAccessibility,
  render,
  screen,
} from "@testing-library/react-native";
import { type StyleProp, StyleSheet, type ViewStyle } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors, palette } from "@/theme";
import { AppBar } from "./app-bar";
import { Button } from "./button";
import { CodeChips, codeGroups } from "./code-chips";
import { ICON_NAMES, Icon } from "./icon";
import { StepBar } from "./step-bar";
import { TabBar, TabBarButton } from "./tab-bar";
import { TopMenu } from "./top-menu";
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
    const button = screen.getByRole("button", { name: "Encerrar carga" });
    expect(button).toHaveStyle({
      backgroundColor: "transparent",
      borderColor: palette.border,
    });
    expect(StyleSheet.flatten(button.props.style as StyleProp<ViewStyle>)?.minHeight).toBe(48);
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

describe("AC-02.10 — tab bar: names, roles, selected state and touch targets", () => {
  test("AC-02.10 TabBar is a tablist, each TabBarButton is a tab with name, selected state and at least 48 px, and onPress is called", async () => {
    const onPress = jest.fn();
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <TabBar>
          <TabBarButton icon="home" label="Início" isFocused onPress={onPress} />
          <TabBarButton icon="wallet" label="Carteira" />
          <TabBarButton icon="user" label="Conta" />
        </TabBar>
      </SafeAreaProvider>,
    );

    // The bar is a tablist but not an accessible element itself: on iOS that would hide its tabs.
    const first = screen.getByRole("tab", { name: "Início", selected: true });
    expect(first.parent?.props.accessibilityRole).toBe("tablist");
    expect(first.parent?.props.accessible).toBeUndefined();
    expect(screen.getByRole("tab", { name: "Carteira", selected: false })).toBeOnTheScreen();
    expect(screen.getByRole("tab", { name: "Conta", selected: false })).toBeOnTheScreen();
    for (const tab of screen.getAllByRole("tab")) {
      const style = StyleSheet.flatten(tab.props.style as StyleProp<ViewStyle>);
      expect(style?.minHeight).toBeGreaterThanOrEqual(48);
    }

    await fireEvent.press(screen.getByRole("tab", { name: "Início" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("AC-02.10 — top menu: names, roles, current section and touch targets", () => {
  test("AC-02.10 TopMenu is a navigation with named links, aria-current page only on the current item, at least 48 px, and onPress is called", async () => {
    const onLoads = jest.fn();
    const onHistory = jest.fn();
    const onAccount = jest.fn();
    const onNewLoad = jest.fn();
    await render(
      <SafeAreaProvider initialMetrics={METRICS}>
        <TopMenu
          brand="Rastreio Fácil"
          items={[
            { key: "loads", label: "Cargas", current: true, onPress: onLoads },
            { key: "history", label: "Histórico", current: false, onPress: onHistory },
            { key: "account", label: "Conta", current: false, onPress: onAccount },
          ]}
          action={{ label: "Nova carga", onPress: onNewLoad }}
        />
      </SafeAreaProvider>,
    );

    expect(screen.getByText("Rastreio Fácil")).toBeOnTheScreen();
    const loads = screen.getByRole("link", { name: "Cargas" });
    // The menu is a navigation landmark but not one accessible element: on iOS that would hide
    // its links. Find it as an ancestor of a link.
    let menu = loads.parent;
    while (menu !== null && menu.props.accessibilityRole !== "navigation") {
      menu = menu.parent;
    }
    expect(menu?.props.accessibilityRole).toBe("navigation");
    expect(menu?.props.accessible).toBeUndefined();
    const history = screen.getByRole("link", { name: "Histórico" });
    const account = screen.getByRole("link", { name: "Conta" });
    const action = screen.getByRole("button", { name: "Nova carga" });
    expect(loads.props["aria-current"]).toBe("page");
    expect(history.props["aria-current"]).toBeUndefined();
    expect(account.props["aria-current"]).toBeUndefined();
    for (const target of [loads, history, account, action]) {
      const style = StyleSheet.flatten(target.props.style as StyleProp<ViewStyle>);
      expect(style?.minHeight).toBeGreaterThanOrEqual(48);
    }

    await fireEvent.press(loads);
    await fireEvent.press(history);
    await fireEvent.press(account);
    await fireEvent.press(action);
    expect(onLoads).toHaveBeenCalledTimes(1);
    expect(onHistory).toHaveBeenCalledTimes(1);
    expect(onAccount).toHaveBeenCalledTimes(1);
    expect(onNewLoad).toHaveBeenCalledTimes(1);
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
