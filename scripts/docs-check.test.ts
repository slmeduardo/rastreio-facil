import { describe, expect, it } from "vitest";
import { checkDocs } from "./docs-check.ts";

const SPEC = "docs/roadmap/parts/09-money.md";
const DECISION = "docs/decisions/0001-use-x.md";

const spec = `# 09 — Money

- **Status:** entregue

## Objetivo
## Decisões fixas
## Fora do escopo
## Arquivos
## Contratos
## Etapas
## Critérios de aceite

### AC-09.1 — Below the minimum

- **Dado** a driver
- **Quando** they withdraw
- **Então** it is refused
- **Prova:** teste \`apps/wallet.test.ts\`

## Riscos e em aberto
`;

const valid: Record<string, string> = {
  [SPEC]: spec,
  "docs/roadmap/ROADMAP.md": "# R\n\n## Agora\n\n## Feito\n\n[09](parts/09-money.md)\n",
  "apps/wallet.test.ts": 'it("AC-09.1 refuses", () => {});',
  [DECISION]: "# 0001\n\n- **Status:** aceita\n\n## Contexto\n\n## Decisão\n\n## Consequências\n",
  "docs/decisions/README.md": "[0001](0001-use-x.md)",
};

/** The problems of the valid repository after `changes` (null removes the file). */
function problems(changes: Record<string, string | null> = {}): string[] {
  const files = new Map(
    Object.entries({ ...valid, ...changes }).filter(
      (entry): entry is [string, string] => entry[1] !== null,
    ),
  );
  return checkDocs({ paths: new Set(files.keys()), read: (path) => files.get(path) ?? "" });
}

it("accepts a valid repository", () => {
  expect(problems()).toEqual([]);
});

describe("AC-00.4 links", () => {
  it.each([
    ["a missing file", "[x](gone.md)", "docs/a.md: broken link gone.md"],
    ["a missing heading", "# A\n[x](#b)", "docs/a.md: no heading for #b"],
    [
      "a missing path written as code",
      "`apps/gone.ts`",
      "docs/a.md: `apps/gone.ts` does not exist",
    ],
  ])("refuses %s", (_name, text, problem) => {
    expect(problems({ "docs/a.md": text })).toEqual([problem]);
  });

  it.each([
    ["an accented heading", "# Sessão: `token` opaco\n[x](#sessão-token-opaco)"],
    ["a folder", "[x](decisions/) and `docs/decisions/`"],
    ["an external link", "[x](https://example.com/a#b)"],
    ["a link inside a code block", "```md\n[x](gone.md)\n```"],
    ["a placeholder", "`docs/roadmap/parts/NN-slug.md` and `apps/*/src`"],
  ])("accepts %s", (_name, text) => {
    expect(problems({ "docs/a.md": text })).toEqual([]);
  });

  it("ignores the frozen plans", () => {
    expect(problems({ "docs/archive/plans/0001.md": "[x](gone.md)" })).toEqual([]);
  });
});

describe("AC-00.5 specs", () => {
  it("refuses a missing section", () => {
    expect(problems({ [SPEC]: spec.replace("## Contratos\n", "") })).toEqual([
      `${SPEC}: missing section "Contratos"`,
    ]);
  });

  it("refuses an unknown status", () => {
    expect(problems({ [SPEC]: spec.replace("entregue", "pronto") }).join()).toContain("pronto");
  });

  it("refuses a spec outside the roadmap", () => {
    expect(problems({ "docs/roadmap/ROADMAP.md": "## Feito\n" }).join()).toContain("not linked");
  });

  it("refuses a part in Feito that was not delivered", () => {
    expect(problems({ [SPEC]: spec.replace("entregue", "em execução") }).join()).toContain(
      "must agree",
    );
  });
});

describe("AC-00.6 acceptance criteria", () => {
  it("refuses a test that does not exist", () => {
    expect(problems({ "apps/wallet.test.ts": null }).join()).toContain("does not exist");
  });

  it("refuses a test that does not mention the criterion", () => {
    // AC-09.10 is another criterion, not AC-09.1.
    expect(problems({ "apps/wallet.test.ts": 'it("AC-09.10 other")' })).toEqual([
      `${SPEC}: apps/wallet.test.ts does not mention AC-09.1`,
    ]);
  });

  it("does not ask for the test before the delivery", () => {
    expect(
      problems({
        [SPEC]: spec.replace("entregue", "aprovada"),
        "docs/roadmap/ROADMAP.md": "[09](parts/09-money.md)\n\n## Feito\n",
        "apps/wallet.test.ts": null,
      }),
    ).toEqual([]);
  });

  it.each([
    ["without a proof", /- \*\*Prova.*\n/, "", "needs a proof"],
    ["with an empty manual proof", /teste `.*`/, "manual", "needs a proof"],
    ["without a step", /- \*\*Quando.*\n/, "", 'no "Quando"'],
    ["of another part", "AC-09.1", "AC-08.1", "must be"],
  ])("refuses a criterion %s", (_name, from, to, problem) => {
    expect(problems({ [SPEC]: spec.replace(from, to) }).join()).toContain(problem);
  });
});

describe("AC-00.7 decisions", () => {
  it.each([
    [
      "without a section",
      { [DECISION]: "- **Status:** aceita\n## Contexto\n## Decisão\n" },
      "Conseq",
    ],
    ["with an unknown status", { [DECISION]: "- **Status:** talvez" }, "unknown status"],
    ["outside the index", { "docs/decisions/README.md": "" }, "not listed"],
    ["with a repeated number", { "docs/decisions/0001-again.md": "" }, "repeated"],
  ])("refuses one %s", (_name, changes, problem) => {
    expect(problems(changes).join()).toContain(problem);
  });
});

it("refuses a CLAUDE.md that is too long", () => {
  expect(problems({ "CLAUDE.md": "a\n".repeat(151) })).toHaveLength(1);
});
