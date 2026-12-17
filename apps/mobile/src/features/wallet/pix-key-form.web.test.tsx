import { click, mount } from "@/test/render-dom";
import { PixKeyForm } from "./pix-key-form";

// Project `web` (jsdom): renders with react-native-web and checks the ARIA attributes in the DOM.

jest.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({ api: {}, accountScope: () => null }),
}));

describe("PixKeyForm ARIA states on the web", () => {
  it("exposes aria-checked on the Pix key types, and follows a tap", async () => {
    const { container } = await mount(<PixKeyForm askCpf={false} onSaved={() => {}} />);
    const radios = () => Array.from(container.querySelectorAll<HTMLElement>('[role="radio"]'));
    const states = () => radios().map((item) => item.getAttribute("aria-checked"));
    const byLabel = (label: string) => {
      const match = radios().find((item) => item.textContent === label);
      if (match === undefined) throw new Error(`no radio ${label}`);
      return match;
    };

    expect(states()).toEqual(["true", "false", "false", "false"]);

    await click(byLabel("E-mail"));
    expect(states()).toEqual(["false", "true", "false", "false"]);
  });
});
