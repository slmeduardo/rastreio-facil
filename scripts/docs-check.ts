/**
 * Checks the documentation: links, specs, acceptance criteria, decisions and the roadmap.
 * Run with `pnpm docs:check`. The rules are explained in docs/quality/definition-of-done.md.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";

/** Every file of the repository, by path. The content is read only when a check needs it. */
export interface Repo {
  paths: ReadonlySet<string>;
  read(path: string): string;
}

const PARTS = "docs/roadmap/parts/";
const ROADMAP = "docs/roadmap/ROADMAP.md";
const DECISIONS = "docs/decisions/";
const CLAUDE_MAX_LINES = 150;

/** Frozen or third-party documents. */
const IGNORED = /^docs\/archive\/plan|^\.claude\/skills\/(?!parte\/|pr\/|SOURCES)|\/\.impeccable\//;

/** Specs name files that do not exist yet; the history, files of its time; a skill, its own files. */
const NAMES_OTHER_FILES =
  /^(docs\/roadmap\/parts\/|docs\/archive\/|CHANGELOG\.md|\.claude\/skills\/)/;

const SPEC_SECTIONS = [
  "Objetivo",
  "Decisões fixas",
  "Fora do escopo",
  "Arquivos",
  "Contratos",
  "Etapas",
  "Critérios de aceite",
  "Riscos e em aberto",
];
const SPEC_STATUS = ["rascunho", "aprovada", "em execução", "entregue"];
const DECISION_SECTIONS = ["Contexto", "Decisão", "Consequências"];
const DECISION_STATUS = /^(proposta|aceita|rejeitada|substituída por \[\d{4}\]\(.+\.md\))$/;

const withoutFences = (text: string) => text.replace(/^( *)(```+)[\s\S]*?^ *\2 *$/gm, "");
const withoutCode = (text: string) => withoutFences(text).replace(/`[^`\n]*`/g, "");
const sections = (text: string) =>
  [...withoutFences(text).matchAll(/^## (.+)$/gm)].map((match) => (match[1] ?? "").trim());
const statusOf = (text: string) => /^- \*\*Status:\*\* (.+)$/m.exec(text)?.[1]?.trim() ?? "";

/** The anchors GitHub gives to the headings of a document. */
function anchorsOf(text: string): Set<string> {
  const seen = new Map<string, number>();
  const anchors = new Set<string>();
  for (const [, heading = ""] of withoutFences(text).matchAll(/^#{1,6} (.+)$/gm)) {
    const slug = heading
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-");
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    anchors.add(count === 0 ? slug : `${slug}-${count}`);
  }
  return anchors;
}

const existsIn = (repo: Repo, path: string) =>
  repo.paths.has(path) || [...repo.paths].some((file) => file.startsWith(`${path}/`));

function checkLinks(repo: Repo, path: string, text: string): string[] {
  const problems: string[] = [];
  for (const [, href = ""] of withoutCode(text).matchAll(/\]\(<?([^)\s>]+)>?\)/g)) {
    if (/^[a-z]+:/i.test(href)) {
      continue;
    }
    const [file = "", anchor] = decodeURI(href).split("#");
    const target = file === "" ? path : posix.join(posix.dirname(path), file).replace(/\/$/, "");
    if (!existsIn(repo, target)) {
      problems.push(`${path}: broken link ${href}`);
    } else if (anchor && target.endsWith(".md") && !anchorsOf(repo.read(target)).has(anchor)) {
      problems.push(`${path}: no heading for ${href}`);
    }
  }
  return problems;
}

/** Paths written as code, such as `docs/README.md`. Placeholders and real .env files are skipped. */
function checkCodePaths(repo: Repo, path: string, text: string): string[] {
  const pattern = /`((?:docs|apps|packages|scripts|\.claude|\.github)\/[^\s`]+)`/g;
  return [...withoutFences(text).matchAll(pattern)]
    .map((match) => (match[1] ?? "").replace(/\/$/, ""))
    .filter((code) => !/[*<>{}…]|NN|\.env(\.local)?$/.test(code))
    .filter((code) => !existsIn(repo, code))
    .map((code) => `${path}: \`${code}\` does not exist`);
}

function missingSections(path: string, text: string, required: string[]): string[] {
  const present = sections(text);
  return required
    .filter((section) => !present.includes(section))
    .map((section) => `${path}: missing section "${section}"`);
}

function checkCriteria(repo: Repo, path: string, text: string, number: string): string[] {
  const delivered = statusOf(text) === "entregue";
  const blocks = withoutFences(text)
    .split(/^(?=#{2,3} )/m)
    .filter((block) => block.startsWith("### AC-"));
  const problems = blocks.length === 0 ? [`${path}: no acceptance criteria`] : [];
  const ids = new Set<string>();
  for (const block of blocks) {
    const id = /^### (AC-\d{2}\.\d+) — \S/.exec(block)?.[1];
    if (id === undefined || !id.startsWith(`AC-${number}.`)) {
      problems.push(`${path}: "${block.split("\n")[0]}" must be "### AC-${number}.N — name"`);
      continue;
    }
    if (ids.has(id)) {
      problems.push(`${path}: ${id} is repeated`);
    }
    ids.add(id);
    for (const step of ["Dado", "Quando", "Então"]) {
      if (!block.includes(`- **${step}** `)) {
        problems.push(`${path}: ${id} has no "${step}"`);
      }
    }
    const proof = /^- \*\*Prova:\*\* (.+)$/m.exec(block)?.[1] ?? "";
    const test = /^teste `([^`]+)`/.exec(proof)?.[1];
    if (test === undefined) {
      if (!/^(comando `[^`]+`|manual, \S)/.test(proof)) {
        problems.push(`${path}: ${id} needs a proof: teste \`path\`, comando \`…\` or manual, …`);
      }
    } else if (delivered && !repo.paths.has(test)) {
      problems.push(`${path}: ${id} is proven by ${test}, which does not exist`);
    } else if (delivered && !new RegExp(`${id.replace(".", "\\.")}(?!\\d)`).test(repo.read(test))) {
      problems.push(`${path}: ${test} does not mention ${id}`);
    }
  }
  return problems;
}

function checkSpecs(repo: Repo): string[] {
  const roadmap = repo.paths.has(ROADMAP) ? repo.read(ROADMAP) : "";
  const done = roadmap.slice(roadmap.indexOf("\n## Feito"));
  const problems: string[] = [];
  for (const path of repo.paths) {
    const file = path.slice(PARTS.length);
    if (!path.startsWith(PARTS) || !file.endsWith(".md") || file === "template.md") {
      continue;
    }
    const number = /^(\d{2})-[a-z0-9-]+\.md$/.exec(file)?.[1];
    if (number === undefined) {
      problems.push(`${path}: the name must be NN-slug.md`);
      continue;
    }
    const text = repo.read(path);
    const status = statusOf(text);
    if (!SPEC_STATUS.includes(status)) {
      problems.push(`${path}: status "${status}" must be one of ${SPEC_STATUS.join(", ")}`);
    }
    problems.push(...missingSections(path, text, SPEC_SECTIONS));
    problems.push(...checkCriteria(repo, path, text, number));
    if (!roadmap.includes(`(parts/${file})`)) {
      problems.push(`${path}: not linked in ${ROADMAP}`);
    } else if (done.includes(`(parts/${file})`) !== (status === "entregue")) {
      problems.push(`${path}: "entregue" and the "Feito" table of ${ROADMAP} must agree`);
    }
  }
  return problems;
}

function checkDecisions(repo: Repo): string[] {
  const index = repo.paths.has(`${DECISIONS}README.md`) ? repo.read(`${DECISIONS}README.md`) : "";
  const numbers = new Set<string>();
  const problems: string[] = [];
  for (const path of repo.paths) {
    const file = path.slice(DECISIONS.length);
    if (!path.startsWith(DECISIONS) || file === "README.md" || file === "template.md") {
      continue;
    }
    const number = /^(\d{4})-[a-z0-9-]+\.md$/.exec(file)?.[1];
    if (number === undefined) {
      problems.push(`${path}: the name must be NNNN-slug.md`);
      continue;
    }
    if (numbers.has(number)) {
      problems.push(`${path}: number ${number} is repeated`);
    }
    numbers.add(number);
    const text = repo.read(path);
    if (!DECISION_STATUS.test(statusOf(text))) {
      problems.push(`${path}: unknown status "${statusOf(text)}"`);
    }
    problems.push(...missingSections(path, text, DECISION_SECTIONS));
    if (!index.includes(`(${file})`)) {
      problems.push(`${path}: not listed in ${DECISIONS}README.md`);
    }
  }
  return problems;
}

export function checkDocs(repo: Repo): string[] {
  const problems = [...checkSpecs(repo), ...checkDecisions(repo)];
  for (const path of repo.paths) {
    if (!path.endsWith(".md") || IGNORED.test(path)) {
      continue;
    }
    const text = repo.read(path);
    problems.push(...checkLinks(repo, path, text));
    if (!NAMES_OTHER_FILES.test(path)) {
      problems.push(...checkCodePaths(repo, path, text));
    }
  }
  if (repo.paths.has("CLAUDE.md")) {
    const lines = repo.read("CLAUDE.md").trimEnd().split("\n").length;
    if (lines > CLAUDE_MAX_LINES) {
      problems.push(`CLAUDE.md: ${lines} lines, the limit is ${CLAUDE_MAX_LINES}`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const listed = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  // Deleted files stay listed until they are staged.
  const paths = new Set(listed.split("\n").filter((path) => path !== "" && existsSync(path)));
  const problems = checkDocs({ paths, read: (path) => readFileSync(path, "utf8") });
  for (const problem of problems) {
    console.error(problem);
  }
  console.log(problems.length === 0 ? "docs: ok" : `docs: ${problems.length} problem(s)`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
