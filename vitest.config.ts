import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  tsconfig: "tsconfig.json",
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: ["tests/setup.ts"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
