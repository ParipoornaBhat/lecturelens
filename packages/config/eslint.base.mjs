import { defineConfig, globalIgnores } from "eslint/config";

export const baseEslintConfig = defineConfig([
  globalIgnores([
    "**/node_modules/**",
    "**/.next/**",
    "**/dist/**",
    "**/build/**",
    "**/out/**",
    "**/next-env.d.ts",
    "**/*.tsbuildinfo",
  ]),
]);

export default baseEslintConfig;
