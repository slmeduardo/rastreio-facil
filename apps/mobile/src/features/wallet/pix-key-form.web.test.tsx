import { click, mount } from "@/test/render-dom";
import { PixKeyForm } from "./pix-key-form";

// Project `web` (jsdom): renders with react-native-web and checks the ARIA attributes in the DOM.

jest.mock("@/features/auth/auth-context", () => ({
  useAuth: () => ({
    state: {
      status: "signedIn",
      user: {
        id: "6f1c2a4e-8b3d-4c5e-9f7a-1b2c3d4e5f60",
        email: "ana@example.com",
        role: "driver",
        emailVerified: true,
        notifyByEmail: true,
      },
    },
    api: {},
    accountScope: () => null,
  }),
}));

function inputByLabel(container: ParentNode, label: string): HTMLInputElement {
  const match = Array.from(container.querySelectorAll<HTMLInputElement>("input")).find(
    (input) => input.getAttribute("aria-label") === label,
  );
  if (match === undefined) throw new Error(`no input labelled ${label}`);
  return match;
}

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

  it("does not mention CPF in the validation error when askCpf is false", async () => {
    const { container } = await mount(<PixKeyForm askCpf={false} onSaved={() => {}} />);
    const save = Array.from(container.querySelectorAll<HTMLElement>('[role="button"]')).find(
      (item) => item.textContent === "Salvar chave Pix",
    );
    if (save === undefined) throw new Error("no save button");

    await click(save);

    expect(container.textContent).toContain("Confira a chave Pix e a senha.");
    expect(container.textContent).not.toContain("Confira o CPF");
  });
});

describe("AC-05.11 — Chave Pix sem preenchimento do navegador", () => {
  it("AC-05.11 keeps CPF and Pix key out of browser autofill and exposes the account e-mail only as a hidden username", async () => {
    const { container } = await mount(<PixKeyForm askCpf onSaved={() => {}} />);
    const cpf = inputByLabel(container, "CPF");
    const pixKey = inputByLabel(container, "Chave Pix");

    expect(cpf.getAttribute("autocomplete")).toBe("off");
    expect(pixKey.getAttribute("autocomplete")).toBe("off");
    for (const field of [cpf, pixKey]) {
      for (const attribute of ["name", "id", "autocomplete"]) {
        const value = field.getAttribute(attribute);
        if (value !== null) {
          expect(value.toLowerCase()).not.toMatch(/email|user/);
        }
      }
    }

    const password = inputByLabel(container, "Senha da conta");
    expect(password.getAttribute("autocomplete")).toBe("current-password");
    expect(container.textContent).toContain("Senha da conta");

    const usernames = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[autocomplete="username"]'),
    );
    expect(usernames).toHaveLength(1);
    const username = usernames[0];
    if (username === undefined) throw new Error("no username input");

    expect(username.readOnly).toBe(true);
    expect(username.value).toBe("ana@example.com");
    expect(username.getAttribute("tabindex")).toBe("-1");
    expect(
      username.getAttribute("aria-hidden") === "true" ||
        username.closest('[aria-hidden="true"]') !== null,
    ).toBe(true);
    expect(username.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );
  });
});
