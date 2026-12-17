import { LOCAL_DATA_CLEANERS } from "./local-data";

// The app has no Node types (it is not a Node package): the few fs calls used here, typed locally.
type DirEntry = { name: string; isDirectory(): boolean };
type Fs = {
  readdirSync(path: string, options: { withFileTypes: true }): DirEntry[];
  readFileSync(path: string, encoding: "utf8"): string;
};
declare const __dirname: string;
const { readdirSync, readFileSync } = jest.requireActual<Fs>("node:fs");

jest.mock("expo-secure-store", () => ({ AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 42 }));

/**
 * Guard of rule 13: every file that stores data on the device (or runs a background task) is tied
 * to a cleaner of LOCAL_DATA_CLEANERS, or listed as an exception with the reason. A plan that adds
 * storage without a cleaner sees this test fail.
 */
const LOCAL_DATA_SOURCES: Record<string, readonly string[]> = {
  "features/auth/session-storage.ts": ["session", "account-owner"],
  "features/auth/session-storage.web.ts": ["session", "account-owner"],
};

const EXCEPTIONS: Record<string, string> = {
  "features/auth/install-marker.ts": "install marker only: no account data",
};

const STORAGE_USE =
  /from\s+["'](expo-secure-store|expo-sqlite[^"']*|expo-file-system[^"']*|expo-task-manager)["']|\blocalStorage\b/;

const SRC = __dirname.replace(/[\\/]features[\\/]auth$/, "");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    const isSource = /\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name);
    return isSource ? [path] : [];
  });
}

describe("local data coverage", () => {
  const storing = sourceFiles(SRC)
    .filter((path) => STORAGE_USE.test(readFileSync(path, "utf8")))
    .map((path) =>
      path
        .slice(SRC.length + 1)
        .split("\\")
        .join("/"),
    );

  it("finds the storage of this plan (the scan works)", () => {
    expect(storing).toEqual(expect.arrayContaining(Object.keys(LOCAL_DATA_SOURCES)));
  });

  it("ties every file that stores on the device to a cleaner or an exception", () => {
    const uncovered = storing.filter((file) => !(file in LOCAL_DATA_SOURCES || file in EXCEPTIONS));
    expect(uncovered).toEqual([]);
  });

  it("only names cleaners that exist", () => {
    const names = new Set(LOCAL_DATA_CLEANERS.map((cleaner) => cleaner.name));
    const cited = Object.values(LOCAL_DATA_SOURCES).flat();
    expect(cited.filter((name) => !names.has(name))).toEqual([]);
  });
});
