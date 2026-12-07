// The app has no Node types (it is not a Node package): the one fs call used here, typed locally.
type Fs = { readFileSync(path: string, encoding: "utf8"): string };
declare const __dirname: string;
const { readFileSync } = jest.requireActual<Fs>("node:fs");

const read = (path: string) => readFileSync(`${__dirname}/${path}`, "utf8");

/** Every module a source imports: `import … from`, bare `import "…"`, `require()` and `import()`. */
function importsOf(source: string): string[] {
  const pattern =
    /\bimport\s+(?:[^"';]*?\s+from\s+)?["']([^"']+)["']|\b(?:require|import)\s*\(\s*["']([^"']+)["']\s*\)/g;
  return [...source.matchAll(pattern)].map((match) => match[1] ?? match[2] ?? "");
}

/**
 * The boot files run before the router (plan 0014): they import nothing of `features/`, React or
 * storage, so `src/entry.ts` loads nothing heavy or with effects before the token leaves the URL.
 */
const BOOT_FILES = [
  "links/link-token.ts",
  "links/link-token-capture.ts",
  "links/link-token-capture.web.ts",
];
const BOOT_ALLOWED_IMPORTS = ["@rastreio/shared", "./link-token"];

describe("entry", () => {
  it("captures the link token before the router", () => {
    expect(importsOf(read("entry.ts"))).toEqual([
      "./links/link-token-capture",
      "expo-router/entry",
    ]);
  });

  it("is the main of the app", () => {
    const manifest: unknown = JSON.parse(read("../package.json"));
    expect(manifest).toEqual(expect.objectContaining({ main: "./src/entry.ts" }));
  });

  it.each(BOOT_FILES)("lets %s import only the allowed modules", (file) => {
    for (const imported of importsOf(read(file))) {
      expect(BOOT_ALLOWED_IMPORTS).toContain(imported);
    }
  });

  it("reads every kind of import", () => {
    expect(
      importsOf(
        [
          'import "./a";',
          'import { b } from "./b";',
          'import type { C } from "./c";',
          "import * as d from './d';",
          'const e = require("./e");',
          'void import("./f");',
        ].join("\n"),
      ),
    ).toEqual(["./a", "./b", "./c", "./d", "./e", "./f"]);
  });
});
