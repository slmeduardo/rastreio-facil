import { TERMS_SECTIONS } from "./terms-content";

const NAME_PARAGRAPH =
  "Guardamos o primeiro nome do motorista e o nome da empresa do embarcador. O embarcador vê só o primeiro nome de quem leva a carga dele.";

function section(title: string) {
  const found = TERMS_SECTIONS.find((candidate) => candidate.title === title);
  if (found === undefined) {
    throw new Error(`missing section ${title}`);
  }
  return found;
}

describe("terms-content (part 03: name and deletion)", () => {
  it('has the "Seu nome" section with the name paragraph', () => {
    expect(section("Seu nome").paragraphs).toContain(NAME_PARAGRAPH);
  });

  it("the deletion section says the name, e-mail and password are erased", () => {
    const deletion = section("Excluir a conta e pedir seus dados");
    const text = deletion.paragraphs.join("\n");
    expect(text).toContain("apagamos nome, e-mail e senha");
  });
});
