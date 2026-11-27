import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

const config = [
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts", "test-results/**", "playwright-report/**"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    // CLAUDE.md §4: el motor jurídico es puro y determinista (sin LLM, red, I/O ni reloj).
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: ["@/services/*", "**/services/**", "@anthropic-ai/*", "openai", "next/*", "react", "node:*"] }],
      "no-restricted-globals": ["error", "fetch", "XMLHttpRequest", "process"],
      "no-restricted-properties": ["error", { object: "Date", property: "now" }, { object: "Math", property: "random" }],
    },
  },
];

export default config;
