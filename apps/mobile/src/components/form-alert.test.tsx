import { render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { FormAlert } from "./form-alert";

describe("FormAlert", () => {
  it("draws nothing without a message", async () => {
    await render(<FormAlert message={null} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("announces each new message on iOS (VoiceOver has no live regions)", async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => {});
    try {
      const view = await render(<FormAlert message={null} />);
      expect(announce).not.toHaveBeenCalled();
      await view.rerender(<FormAlert message="E-mail ou senha incorretos." />);
      expect(screen.getByRole("alert")).toHaveTextContent("E-mail ou senha incorretos.");
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith("E-mail ou senha incorretos.");
      await view.rerender(<FormAlert message="E-mail ou senha incorretos." />);
      expect(announce).toHaveBeenCalledTimes(1);
    } finally {
      announce.mockRestore();
    }
  });
});
