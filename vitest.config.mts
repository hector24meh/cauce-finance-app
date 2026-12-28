import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"],
    // Las pruebas de integración comparten una BD de prueba: se ejecutan en serie.
    fileParallelism: false,
    setupFiles: ["tests/setup.ts"],
    coverage: { include: ["src/lib/**", "src/services/**"] },
  },
});
