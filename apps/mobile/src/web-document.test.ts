import config from "../app.config";

// The app has no Node types (it is not a Node package): the one fs call used here, typed locally.
type Fs = { readFileSync(path: string, encoding: "utf8"): string };
declare const __dirname: string;
const { readFileSync } = jest.requireActual<Fs>("node:fs");

describe("web document", () => {
  it("sends no Referer from the page (plan 0014)", () => {
    const html = readFileSync(`${__dirname}/../public/index.html`, "utf8");
    const head = /<head>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? "";

    expect(head).toContain('<meta name="referrer" content="no-referrer"');
  });

  it("renders a single page, the only output that uses public/index.html", () => {
    expect(config.web?.output).toBe("single");
  });
});
