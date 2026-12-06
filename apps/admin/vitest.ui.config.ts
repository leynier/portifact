import { defineConfig } from "vitest/config";

// The panel's screens, in happy-dom with a stubbed API (src/ui/test-support.tsx).
export default defineConfig({
  oxc: { jsx: { runtime: "automatic" } },
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
    environment: "happy-dom",
    include: ["src/ui/**/*.test.{ts,tsx}"],
    setupFiles: ["src/ui/test-setup.ts"],
    coverage: {
      provider: "istanbul",
      reporter: ["text", "json-summary"],
      reportsDirectory: "coverage/ui",
      include: ["src/ui/**/*.{ts,tsx}"],
      exclude: [
        "src/ui/**/*.test.{ts,tsx}",
        "src/ui/test-setup.ts",
        "src/ui/test-support.tsx",
        "src/ui/main.tsx",
      ],
      thresholds: { lines: 85, branches: 80, functions: 85, statements: 85 },
    },
  },
});
