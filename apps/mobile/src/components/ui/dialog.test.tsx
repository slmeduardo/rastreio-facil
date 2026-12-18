import { render, screen } from "@testing-library/react-native";
import { Dimensions, Platform, StyleSheet, type ViewStyle } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { colors, radius } from "@/theme";
import { Dialog } from "./dialog";

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

const TITLE = "Liberar o motorista?";
const MESSAGE = "O motorista sai da carga e um novo código é gerado.";

function setWidth(width: number): void {
  jest.spyOn(Dimensions, "get").mockReturnValue({ width, height: 900, scale: 1, fontScale: 1 });
}

async function renderDialog() {
  await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <Dialog
        visible
        title={TITLE}
        message={MESSAGE}
        confirmLabel="Confirmar liberação"
        onConfirm={() => {}}
        onCancel={() => {}}
      />
    </SafeAreaProvider>,
  );
}

function panelStyle(): ViewStyle {
  return StyleSheet.flatten(screen.getByTestId("dialog-panel").props.style as ViewStyle) ?? {};
}

describe("Dialog layout", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("wide website: centered panel, 440 max width and all four corners radius.xl", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    setWidth(1280);
    await renderDialog();

    expect(panelStyle()).toMatchObject({
      maxWidth: 440,
      borderRadius: radius.xl,
      backgroundColor: colors.background,
    });
    const container = screen.getByTestId("dialog-panel").parent;
    expect(StyleSheet.flatten(container?.props.style as ViewStyle)).toMatchObject({
      justifyContent: "center",
      alignItems: "center",
    });
  });

  test("narrow website: keeps the bottom sheet", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    setWidth(639);
    await renderDialog();

    const style = panelStyle();
    expect(style.maxWidth).toBeUndefined();
    expect(style.borderTopLeftRadius).toBe(radius.sheet);
    expect(style.borderTopRightRadius).toBe(radius.sheet);
    expect(style.borderBottomLeftRadius).toBeUndefined();
    const container = screen.getByTestId("dialog-panel").parent;
    expect(StyleSheet.flatten(container?.props.style as ViewStyle)?.justifyContent).toBe(
      "flex-end",
    );
  });

  test("native: keeps the bottom sheet even on a wide window", async () => {
    setWidth(1280);
    await renderDialog();

    const panel = screen.getByTestId("dialog-panel");
    expect(panel.props.accessibilityViewIsModal).toBe(true);
    expect(panel.props.role).toBeUndefined();
    const style = panelStyle();
    expect(style.maxWidth).toBeUndefined();
    expect(style.borderTopLeftRadius).toBe(radius.sheet);
    expect(style.borderTopRightRadius).toBe(radius.sheet);
  });

  test("website: panel is a modal dialog named by its title", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    setWidth(1280);
    await renderDialog();

    const dialog = screen.getByTestId("dialog-panel");
    expect(dialog).toBeOnTheScreen();
    expect(dialog.props.role).toBe("dialog");
    expect(dialog.props["aria-modal"]).toBe(true);
    expect(dialog.props["aria-label"]).toBe(TITLE);
  });
});
