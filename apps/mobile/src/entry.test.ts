// The app has no Node types (it is not a Node package): the fs calls used here, typed locally.
type Fs = {
  readFileSync(path: string, encoding: "utf8"): string;
  readdirSync(path: string): string[];
  readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): { name: string; isDirectory(): boolean }[];
};
declare const __dirname: string;
const { readFileSync, readdirSync } = jest.requireActual<Fs>("node:fs");

const read = (path: string) => readFileSync(`${__dirname}/${path}`, "utf8");

/** Every module a source imports: `import … from`, bare `import "…"`, `require()` and `import()`. */
function importsOf(source: string): string[] {
  const pattern =
    /\bimport\s+(?:[^"';]*?\s+from\s+)?["']([^"']+)["']|\b(?:require|import)\s*\(\s*["']([^"']+)["']\s*\)/g;
  return [...source.matchAll(pattern)].map((match) => match[1] ?? match[2] ?? "");
}

/** The screen files of src/links/ (plan 0015): React allowed, and no boot file imports them. */
const LINK_SCREEN_FILES = [
  "link-messages.ts",
  "link-problem.tsx",
  "link-view.ts",
  "use-link-outcome.ts",
  "use-link-token.ts",
];
/** The entries of src/links/: the boot file check is not recursive, so a subfolder fails below. */
const LINKS_ENTRIES = readdirSync(`${__dirname}/links`, { withFileTypes: true });
/**
 * The boot files run before the router (plan 0014): they import nothing of `features/`, React or
 * storage, so `src/entry.ts` loads nothing heavy or with effects before the token leaves the URL.
 * Every other source file of src/links/ is a boot file: a new one is checked without editing this.
 */
const BOOT_FILES = LINKS_ENTRIES.map((entry) => entry.name)
  .filter(
    (name) =>
      /\.[cm]?[jt]sx?$/.test(name) && !name.includes(".test.") && !LINK_SCREEN_FILES.includes(name),
  )
  .map((name) => `links/${name}`);
const BOOT_ALLOWED_IMPORTS = ["@rastreio/shared", "./link-token"];

describe("entry", () => {
  it("captures the link token before the router", () => {
    expect(importsOf(read("entry.ts"))).toEqual([
      "./links/link-token-capture",
      "expo-router/entry",
      "./features/tracking/location-task",
    ]);
  });

  it("is the main of the app", () => {
    const manifest: unknown = JSON.parse(read("../package.json"));
    expect(manifest).toEqual(expect.objectContaining({ main: "./src/entry.ts" }));
  });

  it.each(LINK_SCREEN_FILES)("lists %s, a file that exists in src/links/", (name) => {
    expect(readdirSync(`${__dirname}/links`)).toContain(name);
  });

  it("src/links/ has no subfolder (its files would escape the boot file check)", () => {
    expect(LINKS_ENTRIES.filter((entry) => entry.isDirectory()).map((entry) => entry.name)).toEqual(
      [],
    );
  });

  it("finds the three boot files (canary of a filter that takes out too much)", () => {
    expect(BOOT_FILES).toEqual(
      expect.arrayContaining([
        "links/link-token.ts",
        "links/link-token-capture.ts",
        "links/link-token-capture.web.ts",
      ]),
    );
  });

  it.each(BOOT_FILES)("lets %s import only the allowed modules", (file) => {
    for (const imported of importsOf(read(file))) {
      expect(BOOT_ALLOWED_IMPORTS).toContain(imported);
    }
  });

  // Plan 0017: `links → api`, never back (a cycle at load time). Tests included: they would hide it.
  it.each(readdirSync(`${__dirname}/api`).filter((name) => /\.[cm]?[jt]sx?$/.test(name)))(
    "api/%s imports nothing of src/links/",
    (name) => {
      for (const imported of importsOf(read(`api/${name}`))) {
        expect(imported).not.toMatch(/^@\/links\/|(^|\/)links\//);
      }
    },
  );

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
