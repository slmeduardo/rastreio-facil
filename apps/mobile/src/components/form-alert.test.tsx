import { render, screen } from "@testing-library/react-native";
import { AccessibilityInfo } from "react-native";
import { colors } from "@/theme";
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

  it("without a tone, an error: the danger color (the uses before plan 0016)", async () => {
    await render(<FormAlert message="E-mail ou senha incorretos." />);
    expect(screen.getByRole("alert")).toHaveStyle({ color: colors.danger });
  });

  it("tone info: the label color, the same role and the same announcement", async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, "announceForAccessibility")
      .mockImplementation(() => {});
    announce.mockClear(); // the jest-expo mock keeps the calls of the tests above
    try {
      const view = await render(<FormAlert message={null} tone="info" />);
      await view.rerender(<FormAlert message="Enviamos um link." tone="info" />);
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent("Enviamos um link.");
      expect(alert).toHaveStyle({ color: colors.label });
      expect(alert).not.toHaveStyle({ color: colors.danger });
      expect(alert.props.accessibilityLiveRegion).toBe("polite");
      expect(announce).toHaveBeenCalledTimes(1);
      expect(announce).toHaveBeenCalledWith("Enviamos um link.");
    } finally {
      announce.mockRestore();
    }
  });
});
