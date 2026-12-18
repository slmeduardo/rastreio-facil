import { act, type ReactElement, useState } from "react";
import { click, type Mounted, mount } from "@/test/render-dom";
import { CheckboxField } from "./checkbox-field";
import { SubmitButton } from "./submit-button";
import { TextField } from "./text-field";
import { Button } from "./ui/button";
import { TabBar, TabBarButton } from "./ui/tab-bar";

// Project `web` (jsdom): renders with react-native-web and checks the ARIA attributes in the DOM.

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

async function rerender({ root }: Mounted, element: ReactElement): Promise<void> {
  await act(async () => {
    root.render(element);
  });
}

function byRole(container: Element, role: string): HTMLElement {
  const element = container.querySelector<HTMLElement>(`[role="${role}"]`);
  if (element === null) throw new Error(`no element with role ${role}`);
  return element;
}

function Toggle({ initial }: { initial: boolean }) {
  const [value, setValue] = useState(initial);
  return <CheckboxField label="Li e aceito os termos" value={value} onValueChange={setValue} />;
}

const TABS = [
  { icon: "home", label: "Carga" },
  { icon: "wallet", label: "Carteira" },
  { icon: "user", label: "Conta" },
] as const;

function Tabs() {
  const [active, setActive] = useState(0);
  return (
    <TabBar>
      {TABS.map((tab, index) => (
        <TabBarButton
          key={tab.label}
          icon={tab.icon}
          label={tab.label}
          isFocused={index === active}
          onPress={() => setActive(index)}
        />
      ))}
    </TabBar>
  );
}

describe("ARIA states on the web", () => {
  it("checkbox exposes aria-checked false and true, and follows a tap", async () => {
    const { container } = await mount(<Toggle initial={false} />);
    expect(byRole(container, "checkbox").getAttribute("aria-checked")).toBe("false");

    await click(byRole(container, "checkbox"));
    expect(byRole(container, "checkbox").getAttribute("aria-checked")).toBe("true");

    await click(byRole(container, "checkbox"));
    expect(byRole(container, "checkbox").getAttribute("aria-checked")).toBe("false");
  });

  it("text field exposes aria-invalid and links the hint with aria-describedby", async () => {
    const { container, root } = await mount(
      <TextField
        label="Senha"
        description="De 10 a 128 caracteres."
        value=""
        onChangeText={() => {}}
      />,
    );
    const input = () => {
      const element = container.querySelector<HTMLInputElement>("input");
      if (element === null) throw new Error("no input");
      return element;
    };

    expect(input().getAttribute("aria-invalid")).toBeNull();
    const hintId = input().getAttribute("aria-describedby");
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId ?? "")?.textContent).toBe("De 10 a 128 caracteres.");

    await rerender(
      { container, root },
      <TextField
        label="Senha"
        description="De 10 a 128 caracteres."
        error="Confira a senha."
        value=""
        onChangeText={() => {}}
      />,
    );
    expect(input().getAttribute("aria-invalid")).toBe("true");
    expect(input().getAttribute("aria-describedby")).toBe(hintId);
    expect(document.getElementById(hintId ?? "")?.textContent).toBe("Confira a senha.");

    await rerender(
      { container, root },
      <TextField label="Senha" value="" onChangeText={() => {}} />,
    );
    expect(input().getAttribute("aria-invalid")).toBeNull();
    expect(input().getAttribute("aria-describedby")).toBeNull();
  });

  it("submit button exposes aria-busy false and true", async () => {
    const { container, root } = await mount(
      <SubmitButton label="Entrar" busyLabel="Entrando…" onPress={() => {}} />,
    );
    expect(byRole(container, "button").getAttribute("aria-busy")).toBe("false");

    await rerender(
      { container, root },
      <SubmitButton label="Entrar" busyLabel="Entrando…" busy onPress={() => {}} />,
    );
    expect(byRole(container, "button").getAttribute("aria-busy")).toBe("true");

    await rerender(
      { container, root },
      <SubmitButton label="Entrar" busyLabel="Entrando…" onPress={() => {}} />,
    );
    expect(byRole(container, "button").getAttribute("aria-busy")).toBe("false");
  });

  it("button exposes aria-busy false and true", async () => {
    const { container, root } = await mount(<Button label="Pagar" busyLabel="Gerando o Pix…" />);
    expect(byRole(container, "button").getAttribute("aria-busy")).toBe("false");

    await rerender({ container, root }, <Button label="Pagar" busyLabel="Gerando o Pix…" busy />);
    expect(byRole(container, "button").getAttribute("aria-busy")).toBe("true");

    await rerender({ container, root }, <Button label="Pagar" busyLabel="Gerando o Pix…" />);
    expect(byRole(container, "button").getAttribute("aria-busy")).toBe("false");
  });

  it("tab bar exposes aria-selected on every tab, and follows a tap", async () => {
    const { container } = await mount(<Tabs />);
    const tabs = () => Array.from(container.querySelectorAll<HTMLElement>('[role="tab"]'));
    const selected = () => tabs().map((tab) => tab.getAttribute("aria-selected"));

    expect(selected()).toEqual(["true", "false", "false"]);

    const second = tabs()[1];
    if (second === undefined) throw new Error("no second tab");
    await click(second);
    expect(selected()).toEqual(["false", "true", "false"]);
  });

  it("checkbox, submit button and button expose disabled as aria-disabled true", async () => {
    const { container: checkbox } = await mount(
      <CheckboxField
        label="Li e aceito os termos"
        value={false}
        disabled
        onValueChange={() => {}}
      />,
    );
    expect(byRole(checkbox, "checkbox").getAttribute("aria-disabled")).toBe("true");

    const { container: submit } = await mount(
      <SubmitButton label="Entrar" busyLabel="Entrando…" disabled onPress={() => {}} />,
    );
    expect(byRole(submit, "button").getAttribute("aria-disabled")).toBe("true");

    const { container: button } = await mount(<Button label="Pagar" disabled />);
    expect(byRole(button, "button").getAttribute("aria-disabled")).toBe("true");
  });
});
