// The app has no Node types (it is not a Node package): the few fs calls used here, typed locally.
type DirEntry = { name: string; isDirectory(): boolean };
type Fs = {
  readdirSync(path: string, options: { withFileTypes: true }): DirEntry[];
  readFileSync(path: string, encoding: "utf8"): string;
};
declare const __dirname: string;
const { readdirSync, readFileSync } = jest.requireActual<Fs>("node:fs");

// DESIGN.md ("Luz de Posto"): every color comes from src/theme. A hex, rgb() or hsl() literal in
// any other source file fails here, so a screen cannot drift off the palette.
const SRC = `${__dirname}/..`;
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

function sourceFiles(dir: string, prefix = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory()) return sourceFiles(`${dir}/${entry.name}`, `${path}/`);
    return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
  });
}

test("no color literal outside src/theme", () => {
  const offenders = sourceFiles(SRC)
    .filter((path) => !path.startsWith("theme/"))
    .flatMap((path) =>
      readFileSync(`${SRC}/${path}`, "utf8")
        .split("\n")
        .flatMap((line, index) =>
          COLOR_LITERAL.test(line) && !line.trimStart().startsWith("//")
            ? [`${path}:${index + 1}`]
            : [],
        ),
    );
  expect(offenders).toEqual([]);
});
