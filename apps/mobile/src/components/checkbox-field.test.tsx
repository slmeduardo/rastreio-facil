import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";
import { CheckboxField } from "./checkbox-field";

const LABEL = "Li e aceito os termos";

describe("CheckboxField", () => {
  it("is a check box whose state follows value; a tap asks for the opposite", async () => {
    const onValueChange = jest.fn();
    const { rerender } = await render(
      <CheckboxField label={LABEL} value={false} onValueChange={onValueChange} />,
    );
    expect(screen.getByRole("checkbox", { name: LABEL })).not.toBeChecked();
    await fireEvent.press(screen.getByRole("checkbox", { name: LABEL }));
    expect(onValueChange).toHaveBeenCalledWith(true);
    await rerender(<CheckboxField label={LABEL} value onValueChange={onValueChange} />);
    expect(screen.getByRole("checkbox", { name: LABEL })).toBeChecked();
    await fireEvent.press(screen.getByRole("checkbox", { name: LABEL }));
    expect(onValueChange).toHaveBeenLastCalledWith(false);
  });

  it("disabled: does not call onValueChange", async () => {
    const onValueChange = jest.fn();
    await render(
      <CheckboxField label={LABEL} value={false} onValueChange={onValueChange} disabled />,
    );
    expect(screen.getByRole("checkbox", { name: LABEL })).toBeDisabled();
    await fireEvent.press(screen.getByRole("checkbox", { name: LABEL }));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("the error shows under the box with role alert", async () => {
    await render(
      <CheckboxField label={LABEL} value={false} onValueChange={() => {}} error="Aceite." />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Aceite.");
  });
});

describe("CheckboxField: the space bar on the web", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const keyDown = (key: string) => ({ nativeEvent: { key }, preventDefault: jest.fn() });

  it("space toggles and does not scroll the page; other keys do nothing", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    const onValueChange = jest.fn();
    await render(<CheckboxField label={LABEL} value={false} onValueChange={onValueChange} />);
    const space = keyDown(" ");
    await fireEvent(screen.getByRole("checkbox", { name: LABEL }), "keyDown", space);
    expect(onValueChange).toHaveBeenCalledWith(true);
    expect(space.preventDefault).toHaveBeenCalled();
    await fireEvent(screen.getByRole("checkbox", { name: LABEL }), "keyDown", keyDown("a"));
    expect(onValueChange).toHaveBeenCalledTimes(1);
  });

  it("disabled: space does nothing", async () => {
    jest.replaceProperty(Platform, "OS", "web");
    const onValueChange = jest.fn();
    await render(
      <CheckboxField label={LABEL} value={false} onValueChange={onValueChange} disabled />,
    );
    // Called directly: the testing library skips events on disabled elements by itself.
    const { onKeyDown } = screen.getByRole("checkbox", { name: LABEL }).props;
    onKeyDown(keyDown(" "));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("native: no key handler", async () => {
    await render(<CheckboxField label={LABEL} value={false} onValueChange={() => {}} />);
    expect(screen.getByRole("checkbox", { name: LABEL }).props.onKeyDown).toBeUndefined();
  });
});
