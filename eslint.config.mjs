// Biome formats and does the fast lint. ESLint only adds what Biome cannot see:
// rules that need types, the boundaries between folders, and the Expo rules.

import { defineConfig, globalIgnores } from "eslint/config";
import expo from "eslint-config-expo/flat.js";
import boundaries from "eslint-plugin-boundaries";
import tseslint from "typescript-eslint";

const TEST_FILES = [
  "**/*.test.{ts,tsx}",
  "**/*.test.web.{ts,tsx}",
  "**/*.{spec,int-spec}.ts",
  "**/test-database.ts",
];

/**
 * Who may import from whom, folder by folder. The same folder is always allowed.
 * Explained in docs/architecture/overview.md: change both together.
 */
const API_IMPORTS = {
  common: [],
  config: [],
  db: ["config"],
  mail: ["common", "config"],
  payments: ["common", "config", "db", "mail"],
  notifications: ["common", "config", "db", "mail"],
  auth: ["common", "config", "db", "mail", "payments"],
  admin: ["auth", "common", "config", "db", "mail", "loads", "payments", "wallet"],
  health: ["auth", "db"],
  places: ["auth", "common", "config"],
  loads: ["auth", "common", "config", "db", "payments"],
  wallet: ["auth", "common", "db", "payments"],
};

const MOBILE_IMPORTS = {
  theme: [],
  config: [],
  api: ["config"],
  components: ["theme"],
  navigation: ["components", "theme", "features/auth"],
  links: ["api", "navigation", "theme"],
  hooks: ["api", "features/auth"],
  app: ["components", "navigation", "features/*"],
  // Every feature may use these folders; another feature only when listed below.
  "features/*": ["api", "components", "config", "hooks", "links", "navigation", "theme"],
  "features/account": ["features/auth"],
  "features/admin": [],
  "features/auth": ["features/legal", "features/tracking"],
  "features/credits": ["features/load"],
  // dev-only gallery
  "features/design-system": ["features/auth", "features/driver", "features/wallet"],
  "features/driver": ["features/auth", "features/tracking"],
  "features/history": ["features/load"],
  "features/home": ["features/auth", "features/driver", "features/load"],
  "features/legal": [],
  "features/load": ["features/auth", "features/tracking"],
  "features/tracking": ["features/auth"],
  "features/wallet": ["features/auth"],
};

/** The boundaries of one app. `src/test/` is only for tests: no folder above may import it. */
function folderBoundaries(root, imports) {
  const concrete = Object.keys(imports).filter((name) => !name.endsWith("/*"));
  const features = concrete.filter((name) => name.startsWith("features/"));
  const expand = (names) => names.flatMap((name) => (name === "features/*" ? features : [name]));
  const allowedFor = (name) => [
    name,
    ...expand(name.startsWith("features/") ? (imports["features/*"] ?? []) : []),
    ...expand(imports[name]),
  ];
  return {
    files: [`${root}/*/**/*.{ts,tsx}`],
    ignores: [...TEST_FILES, `${root}/test/**`],
    plugins: { boundaries },
    settings: {
      "boundaries/elements": [...concrete, "test"].map((name) => ({
        type: name,
        pattern: `${root}/${name}`,
      })),
      // theme may be a single file instead of a folder.
      "boundaries/files": [{ category: "theme", pattern: `${root}/theme.ts` }],
      "import/resolver": { typescript: { project: `${root}/../tsconfig.json` } },
    },
    rules: {
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          policies: concrete.map((name) => ({
            from: { element: { type: name } },
            allow: {
              to: [
                { element: { types: allowedFor(name) } },
                ...(allowedFor(name).includes("theme") ? [{ file: { categories: "theme" } }] : []),
              ],
            },
          })),
        },
      ],
      // A new top-level folder must be added to the table above.
      "boundaries/no-unknown-files": "error",
    },
  };
}

export default defineConfig([
  globalIgnores(["**/dist", "**/.expo", "**/*.d.ts", "apps/mobile/ios", "apps/mobile/android"]),
  {
    files: ["apps/mobile/src/**/*.{ts,tsx}"],
    extends: [expo],
    // tsc already resolves every import, with the aliases and the .web files.
    rules: { "import/no-unresolved": "off", "import/namespace": "off", "import/named": "off" },
  },
  {
    files: ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.ts"],
    plugins: { "@typescript-eslint": tseslint.plugin },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: true },
      ],
    },
  },
  folderBoundaries("apps/api/src", API_IMPORTS),
  folderBoundaries("apps/mobile/src", MOBILE_IMPORTS),
]);
