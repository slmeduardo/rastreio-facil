import { fireEvent, render, screen } from "@testing-library/react-native";
import { Platform } from "react-native";
import { RoleChoice } from "./role-choice";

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
