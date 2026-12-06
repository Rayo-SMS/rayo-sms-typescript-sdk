import { builtinModules } from "node:module";
import eslint from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

const NOT_NODE_ONLY = "src/ must also run on Bun, Deno and edge runtimes: use web-standard APIs.";

export default defineConfig(
  { ignores: ["dist/", "coverage/", "src/generated/"] },
  eslint.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ["eslint.config.js"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // The SDK itself: only web-standard APIs (fetch, URL, Web Crypto), and a public API that spells
    // out its types.
    files: ["src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: builtinModules.map((name) => ({ name, message: NOT_NODE_ONLY })),
          patterns: [{ regex: "^node:", message: NOT_NODE_ONLY }],
        },
      ],
      "no-restricted-globals": [
        "error",
        ...["Buffer", "process", "require", "module", "__dirname", "__filename", "global"].map(
          (name) => ({ name, message: NOT_NODE_ONLY }),
        ),
      ],
      "@typescript-eslint/explicit-module-boundary-types": "error",
    },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
);
