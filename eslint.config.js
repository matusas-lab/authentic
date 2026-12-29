// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

const ASSET_REQUIRE_ALLOW = [
  "\\.(aac|aiff|avif|bmp|caf|db|gif|heic|html|jpeg|jpg|json|m4a|m4v|mov|mp3|mp4|mpeg|mpg|otf|pdf|png|psd|svg|ttf|wav|webm|webp|xml|yaml|yml|zip)$",
];

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", ".expo/**", "coverage/**"],
  },
  {
    files: ["scripts/**/*.{js,mjs,ts}"],
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        fetch: "readonly",
        __dirname: "readonly",
        __filename: "readonly",
      },
    },
  },
  {
    files: ["src/**/*.{ts,tsx}", "modules/**/*.{ts,tsx}", "index.ts"],
    rules: {
      "no-eval": "error",
      "no-implied-eval": "error",
      "@typescript-eslint/no-require-imports": [
        "error",
        { allow: ASSET_REQUIRE_ALLOW },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.type='SequenceExpression'][callee.expressions.1.name='eval']",
          message:
            "Indirect eval() is forbidden; use static ES module imports.",
        },
        {
          selector: "CallExpression[callee.name='eval']",
          message: "eval() is forbidden.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@react-native-async-storage/async-storage",
              message:
                "Use ObservablePersistMMKVv4 (react-native-mmkv v4) instead of AsyncStorage (ADR 0003).",
            },
            {
              name: "expo-sqlite",
              message:
                "Use MMKV v4 + Legend-State v2 repositories instead of SQLite (ADR 0003).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.{ts,tsx}", "index.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@react-native-async-storage/async-storage",
              message:
                "Use ObservablePersistMMKVv4 (react-native-mmkv v4) instead of AsyncStorage (ADR 0003).",
            },
            {
              name: "expo-sqlite",
              message:
                "Use MMKV v4 + Legend-State v2 repositories instead of SQLite (ADR 0003).",
            },
            {
              name: "expo",
              importNames: ["requireNativeModule"],
              message:
                "Import custom native modules from modules/<name>/index.ts instead of calling requireNativeModule in src/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/lib/supabase/client.ts", "src/lib/supabase/supabase.web.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "expo-sqlite",
              message:
                "Use MMKV v4 + Legend-State v2 repositories instead of SQLite (ADR 0003).",
            },
            {
              name: "expo",
              importNames: ["requireNativeModule"],
              message:
                "Import custom native modules from modules/<name>/index.ts instead of calling requireNativeModule in src/.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/utils/**/*.{ts,tsx}", "src/services/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.type='SequenceExpression'][callee.expressions.1.name='eval']",
          message:
            "Indirect eval() is forbidden; use static ES module imports.",
        },
        {
          selector: "ClassDeclaration",
          message:
            "Use idiomatic functional TypeScript (plain types, as const objects, and functions) instead of classes in src/utils and src/services (ADR 0001).",
        },
      ],
    },
  },
  {
    files: ["src/models/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@legendapp/state",
              message:
                "src/models/ must stay pure; never import Legend-State inside src/models/.",
            },
            {
              name: "react-native-mmkv",
              message:
                "src/models/ must stay pure; never import MMKV inside src/models/.",
            },
            {
              name: "@supabase/supabase-js",
              message:
                "src/models/ must stay pure; never import Supabase clients inside src/models/.",
            },
          ],
          patterns: [
            {
              group: ["**/lib/supabase/client*"],
              message:
                "src/models/ must stay pure; import only types from database.types.",
            },
          ],
        },
      ],
    },
  },
]);
