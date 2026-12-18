import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet, type ViewStyle } from "react-native";
import { colors } from "@/theme";
import { RoleChoice } from "./role-choice";

type TestNode = {
  props: { style?: ViewStyle };
  children?: (TestNode | string)[];
};

function circleBorder(card: unknown): unknown {
  const stack: TestNode[] = [card as TestNode];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    const style = StyleSheet.flatten(node.props.style);
    if (style?.width === 22) {
      return style.borderColor;
    }
    for (const child of node.children ?? []) {
      if (typeof child !== "string") stack.push(child);
    }
  }
  throw new Error("no radio circle");
}

describe("RoleChoice: the two cards (rule 3)", () => {
  it("exposes one radiogroup with the two radios and their texts", async () => {
    const onChange = jest.fn();
    await render(<RoleChoice value={null} onChange={onChange} />);
    expect(screen.getByLabelText("Tipo de conta").props.accessibilityRole).toBe("radiogroup");
    expect(screen.getByText("Sou embarcador")).toBeOnTheScreen();
    expect(screen.getByText("Mando cargas e acompanho pelo site")).toBeOnTheScreen();
    expect(screen.getByText("Sou motorista")).toBeOnTheScreen();
    expect(screen.getByText("Transporto e uso o app no celular")).toBeOnTheScreen();
    expect(screen.getByRole("radio", { name: /^Sou embarcador/ })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: /^Sou motorista/ })).not.toBeChecked();
  });
});

describe("RoleChoice: contrast of the unselected cards (AC-03.10)", () => {
  it("AC-03.10 unselected card border and radio circle use fieldBorder; the chosen card uses tint", async () => {
    const { rerender } = await render(<RoleChoice value={null} onChange={() => {}} />);
    const card = (title: string) => screen.getByRole("radio", { name: new RegExp(`^${title}`) });
    const cardBorder = (title: string): unknown =>
      StyleSheet.flatten(card(title).props.style as ViewStyle)?.borderColor;

    expect(cardBorder("Sou embarcador")).toBe(colors.fieldBorder);
    expect(cardBorder("Sou motorista")).toBe(colors.fieldBorder);
    expect(circleBorder(card("Sou embarcador"))).toBe(colors.fieldBorder);
    expect(circleBorder(card("Sou motorista"))).toBe(colors.fieldBorder);

    await rerender(<RoleChoice value="shipper" onChange={() => {}} />);
    expect(cardBorder("Sou embarcador")).toBe(colors.tint);
    expect(circleBorder(card("Sou embarcador"))).toBe(colors.tint);
    expect(cardBorder("Sou motorista")).toBe(colors.fieldBorder);
    expect(circleBorder(card("Sou motorista"))).toBe(colors.fieldBorder);
  });
});

describe("RoleChoice: the space bar on the web", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("space chooses the focused card and does not scroll the page", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    const onChange = jest.fn();
    await render(<RoleChoice value={null} onChange={onChange} />);
    const event = { nativeEvent: { key: " " }, preventDefault: jest.fn() };
    await fireEvent(screen.getByRole("radio", { name: /^Sou motorista/ }), "keyDown", event);
    expect(onChange).toHaveBeenCalledWith("driver");
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("disabled: space does nothing", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    const onChange = jest.fn();
    await render(<RoleChoice value={null} onChange={onChange} disabled />);
    // Called directly: the testing library skips events on disabled elements by itself.
    const { onKeyDown } = screen.getByRole("radio", { name: /^Sou embarcador/ }).props;
    onKeyDown({ nativeEvent: { key: " " }, preventDefault: () => {} });
    expect(onChange).not.toHaveBeenCalled();
  });
});
