import reactHooks from "eslint-plugin-react-hooks";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // Express API, scripts, tests
    files: ["server/**", "scripts/**", "tests/**", "evals/**", "shared/**", "*.ts", "*.mjs"],
    languageOptions: { globals: globals.node },
  },
  {
    // React client
    files: ["client/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // setup/eval scripts read untyped JSON from Chatwoot, WAHA and n8n
    files: ["scripts/**"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  globalIgnores(["dist/**", "client/dist/**", "playwright-report/**", "test-results/**", "n8n/**", "storage-data/**"]),
]);
