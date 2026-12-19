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
  "features/tracking/tracking-store.ts": ["tracking-queue"],
  "features/tracking/location-updates.ts": ["tracking-task", "tracking-queue"],
  "features/tracking/location-task.ts": ["tracking-task", "tracking-queue"],
};

const EXCEPTIONS: Record<string, string> = {
  "api/device-headers.ts":
    "installation id only: not account data, survives logout and deletion (may survive reinstall on iOS)",
  "api/device-headers.web.ts":
    "installation id only: not account data, survives logout and deletion until storage is cleared",
  "api/server-clock.ts":
    "clock offset only: a device fact, not account data, survives logout and deletion",
  "api/server-clock.web.ts":
    "clock offset only: a device fact, not account data, survives logout and deletion until storage is cleared",
  "features/auth/install-marker.ts": "install marker only: no account data",
  "features/admin/admin-session-storage.web.ts":
    "support panel session only: per-tab sessionStorage, never account data or localStorage",
  "features/tracking/receipt-flow.ts":
    "only deletes the camera's cached photo file; keeps nothing on the device",
};

/**
 * Adoption of another tab's session (plan 0013) clears nothing on the device: it is only right
 * while every cleaner of LOCAL_DATA_CLEANERS, of any scope, is listed here with the reason.
 * A new one means reviewing the adoption.
 */
const ADOPTION_REVIEWED_CLEANERS: Record<string, string> = {
  session: "written by the other tab that signed in",
  "account-owner": "written by the tab that signed in, before the session",
  "tracking-task": "native only: the web, the only place with tabs, never collects location",
  "tracking-queue": "native only: the web, the only place with tabs, keeps no points",
};

const STORAGE_MODULE =
  "(?:expo-secure-store|expo-sqlite[^\"']*|expo-file-system[^\"']*|expo-task-manager|@react-native-async-storage/async-storage)";

/** Static imports, `require()` and `import()` of a storage module, and the browser storages. */
const STORAGE_USE = new RegExp(
  [
    `from\\s+["']${STORAGE_MODULE}["']`,
    `\\b(?:require|import)\\s*\\(\\s*["']${STORAGE_MODULE}["']\\s*\\)`,
    "\\blocalStorage\\b",
    "\\bsessionStorage\\b",
    "\\bindexedDB\\b",
    "\\bdocument\\.cookie\\b",
  ].join("|"),
);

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
  it("the storage pattern matches what it must, and nothing alike (the guard keeps working)", () => {
    const positive = [
      'import * as SecureStore from "expo-secure-store";',
      'import { Storage } from "expo-sqlite/kv-store";',
      "import { File } from 'expo-file-system/next';",
      'import * as TaskManager from "expo-task-manager";',
      'import AsyncStorage from "@react-native-async-storage/async-storage";',
      'const SQLite = require("expo-sqlite");',
      "const fs = await import('expo-file-system');",
      'const store = require( "expo-secure-store" );',
      "localStorage.setItem(key, value);",
      "window.sessionStorage.getItem(key);",
      "const request = indexedDB.open(name);",
      'document.cookie = "a=b";',
    ];
    const negative = [
      "const localStorageKey = 1;",
      "const mySessionStorage = createWebSessionStorage(getStorage);",
      'import { deviceSession } from "./session-storage";',
      'import { sessionStore } from "./session-store";',
      'const label = "expo-secure-store is mocked in tests";',
      'require("expo-secure-storage-helper");',
      "const indexedDBName = 'x';",
      "document.cookies = [];",
    ];
    expect(positive.filter((line) => !STORAGE_USE.test(line))).toEqual([]);
    expect(negative.filter((line) => STORAGE_USE.test(line))).toEqual([]);
  });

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

  it("every device cleaner needs a review of the tab adoption (plan 0013)", () => {
    const names = LOCAL_DATA_CLEANERS.map((cleaner) => cleaner.name).sort();
    expect(names).toEqual(Object.keys(ADOPTION_REVIEWED_CLEANERS).sort());
  });

  it("only names cleaners that exist", () => {
    const names = new Set(LOCAL_DATA_CLEANERS.map((cleaner) => cleaner.name));
    const cited = Object.values(LOCAL_DATA_SOURCES).flat();
    expect(cited.filter((name) => !names.has(name))).toEqual([]);
  });
});
