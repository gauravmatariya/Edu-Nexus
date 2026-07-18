import globals from "globals";
import pluginJs from "@eslint/js";

export default [
  pluginJs.configs.recommended,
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
  }
];
