import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // One tsconfig for every file, so the tests that import the iOS app's helpers
  // (apps/mobile) don't need the app's own packages installed to read its tsconfig.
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
