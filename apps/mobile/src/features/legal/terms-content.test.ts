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

describe("AC-14.8 — Termos dizem a regra nova", () => {
  it("AC-14.8 has no minimum coverage percentage and says the driver is paid if the load arrives", () => {
    const text = TERMS_SECTIONS.flatMap(({ paragraphs }) => paragraphs).join("\n");

    expect(text).not.toContain("%");
    expect(text).not.toContain("cobertura de pelo menos");
    expect(text).not.toContain("cobertura mínima");
    expect(text).toContain("qualquer cobertura");
    expect(text).toContain("Cobertura baixa não dá reembolso nem tira o prêmio do motorista.");
    expect(text).toContain(
      "Os R$ 7 só são pagos se a carga chegar: com a foto do canhoto aceita ou a confirmação do embarcador.",
    );
  });

  it("AC-14.8 lists the four outcomes of rule 8", () => {
    const price = section("Preço, crédito e destino dos R$ 15").paragraphs.join("\n");

    expect(price).toContain(
      "Concluída (canhoto aceito ou embarcador confirmou, com qualquer cobertura): R$ 7 para o motorista e R$ 8 para a plataforma.",
    );
    expect(price).toContain(
      "Cancelada pelo embarcador antes de o rastreio começar: R$ 15 em crédito ao embarcador.",
    );
    expect(price).toContain("Código sem uso por 30 dias: R$ 15 em crédito ao embarcador.");
    expect(price).toContain(
      "Entrega não comprovada (sem canhoto nem confirmação do embarcador em 96 horas de rastreio, ou o motorista interrompeu a viagem): os R$ 15 ficam com a plataforma [A CONFIRMAR].",
    );
    expect(price).not.toContain("Cobertura abaixo do mínimo");
  });
});
