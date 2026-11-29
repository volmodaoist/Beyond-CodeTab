import js from "@eslint/js";
import globals from "globals";
import obsidianmd from "eslint-plugin-obsidianmd";
import { defineConfig } from "eslint/config";

export default defineConfig([
  {
    ignores: ["dist/**", "node_modules/**"],
  },
  {
    files: ["src/**/*.ts", "manifest.json", "package.json", "LICENSE"],
    extends: [obsidianmd.configs.recommended],
  },
  {
    files: ["**/*.mjs"],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.browser,
        app: "readonly",
      },
    },
  },
  {
    files: ["**/*.{ts,mjs}"],
    rules: {
      // 即使分支只有 return，也写完整的大括号和多行语句。
      "one-var": ["error", "never"],
      "no-sequences": [
        "error",
        {
          allowInParentheses: false,
        },
      ],
      curly: ["error", "all"],
      "brace-style": [
        "error",
        "1tbs",
        {
          allowSingleLine: false,
        },
      ],
      "max-statements-per-line": [
        "error",
        {
          max: 1,
        },
      ],
      "object-curly-newline": [
        "error",
        {
          ObjectExpression: {
            minProperties: 1,
          },
        },
      ],
      "object-property-newline": "error",
    },
  },
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: "./tsconfig.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
        },
      ],
    },
  },
]);
