import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@lecturelens/db": path.resolve(import.meta.dirname, "packages/db/src"),
      "@lecturelens/ai": path.resolve(import.meta.dirname, "packages/ai/src"),
      "@lecturelens/core": path.resolve(import.meta.dirname, "packages/core/src"),
      "@lecturelens/ui": path.resolve(import.meta.dirname, "packages/ui/src"),
      "@": path.resolve(import.meta.dirname, "src"),
      // `server-only` throws outside the React server environment; it's a no-op in tests.
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup-env.ts"],
    globalSetup: ["tests/global-setup.ts"],
    // Integration tests share one database – run files sequentially.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
