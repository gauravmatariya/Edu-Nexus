import globals from "globals";
import pluginJs from "@eslint/js";

export default [
  pluginJs.configs.recommended,
  // ── General Node.js rules ─────────────────────────────────────────────────
  {
    languageOptions: { globals: globals.node },
    rules: {
      "no-unused-vars": ["error", {
        "argsIgnorePattern": "^_|^req$|^res$|^next$|^err$|^e$",
        "varsIgnorePattern": "^_",
        "ignoreRestSiblings": true,
        "caughtErrors": "none"
      }],
      "no-undef": "error",
      "no-useless-escape": "off",
      "no-control-regex": "off",
      "preserve-caught-error": "off"
    }
  },
  // ── Test files: add Jest globals ──────────────────────────────────────────
  // Applies to any file matching **/*.test.js or **/*.spec.js
  {
    files: ["**/*.test.js", "**/*.spec.js", "tests/**/*.js"],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,   // describe, test, expect, beforeEach, afterEach, etc.
        jest: "readonly",  // jest.fn(), jest.mock(), jest.spyOn()
      }
    },
    rules: {
      // Relax some rules that are noisy in test files
      "no-unused-vars": ["warn", {
        "argsIgnorePattern": "^_",
        "varsIgnorePattern": "^_",
        "caughtErrors": "none"
      }],
    }
  }
];
