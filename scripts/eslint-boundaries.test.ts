import { ESLint } from "eslint";
import { expect, it } from "vitest";

const eslint = new ESLint();

/** The rules that fail for `code`, as if it were the content of the existing file `path`. */
async function failures(path: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath: path });
  return (result?.messages ?? []).filter(({ severity }) => severity === 2).map((m) => m.ruleId);
}

// The first run loads the TypeScript project.
const TIMEOUT_MS = 60_000;
const MOBILE = "apps/mobile/src";
const API = "apps/api/src";

it.each([
  ["another feature", `${MOBILE}/features/wallet/request-id.ts`, "@/features/load/load-status"],
  ["a feature from a component", `${MOBILE}/components/card.tsx`, "@/features/auth/mask-email"],
  ["test helpers from a screen", `${MOBILE}/features/load/load-status.ts`, "@/test/app-state"],
  ["loads from payments", `${API}/payments/pix-fee.ts`, "../loads/coverage.js"],
])(
  "AC-00.1 refuses to import %s",
  async (_name, path, target) => {
    expect(await failures(path, `import "${target}";\n`)).toEqual(["boundaries/dependencies"]);
  },
  TIMEOUT_MS,
);

it.each([
  ["a shared component", `${MOBILE}/features/wallet/request-id.ts`, "@/components/card"],
  ["payments from loads", `${API}/loads/coverage.ts`, "../payments/pix-fee.js"],
])(
  "AC-00.1 allows to import %s",
  async (_name, path, target) => {
    expect(await failures(path, `import "${target}";\n`)).toEqual([]);
  },
  TIMEOUT_MS,
);

it(
  "AC-00.2 refuses a forgotten promise",
  async () => {
    const code = "export function run(save: () => Promise<void>) {\n  save();\n}\n";
    expect(await failures(`${API}/payments/pix-fee.ts`, code)).toEqual([
      "@typescript-eslint/no-floating-promises",
    ]);
  },
  TIMEOUT_MS,
);
