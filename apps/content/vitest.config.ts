import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const migrations = await readD1Migrations(
    fileURLToPath(new URL("../../packages/db/migrations", import.meta.url)),
  );
  const accessMigrations = await readD1Migrations(
    fileURLToPath(new URL("../../packages/db/access-migrations", import.meta.url)),
  );
  return {
    resolve: {
      alias: {
        "@portifact/render/diagrams-bundle": fileURLToPath(
          new URL("./test/diagrams-bundle.stub.ts", import.meta.url),
        ),
        "@portifact/render/diagrams-version": fileURLToPath(
          new URL("./test/diagrams-version.stub.ts", import.meta.url),
        ),
      },
    },
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // The second region (decision 0005): its own control and access log databases and its
          // own bucket. The configuration binds the real ones; tests use these local ones.
          d1Databases: ["DB_EU", "ACCESS_DB_EU"],
          r2Buckets: ["ARTIFACTS_EU"],
          // The data Worker the configuration binds by `script_name` (decision 0026), from its
          // bundle (`bun run --cwd apps/data build`; turbo builds it before these tests): the
          // page's data routes reach the real documents object, on real SQLite storage.
          workers: [
            {
              name: "portifact-data",
              modules: [
                {
                  type: "ESModule",
                  path: "index.js",
                  contents: readFileSync(
                    fileURLToPath(new URL("../data/dist/index.js", import.meta.url).href),
                    "utf8",
                  ),
                },
              ],
              compatibilityDate: "2026-08-01",
              compatibilityFlags: ["nodejs_compat"],
              durableObjects: { DOCUMENTS: { className: "ArtifactDocuments", useSQLite: true } },
            },
          ],
          bindings: {
            // Every handle refuses the other side's tables (packages/db/src/region-guard.ts).
            REGION_GUARD: process.env.REGION_GUARD ?? "strict",
            // Fixed value that only exists in local tests. The real one uses wrangler secret.
            READ_SESSION_SECRET: "test-only-read-session-secret-0123456789abcdef",
            TEST_MIGRATIONS: migrations,
            TEST_ACCESS_MIGRATIONS: accessMigrations,
          },
        },
      }),
    ],
    test: {
      // CI runs every package's tests at once on one runner; time budgets are asserted
      // explicitly where they matter, so the timeout only catches hangs.
      testTimeout: 30_000,
      // Hooks start the Worker and its databases; the 10 second default fails on a slow runner.
      hookTimeout: 30_000,
      include: ["test/**/*.test.ts"],
      setupFiles: ["./test/apply-migrations.ts"],
      coverage: {
        provider: "istanbul" as const,
        reporter: ["text", "json-summary"],
        include: ["src/**/*.ts"],
        thresholds: { lines: 95, branches: 95, functions: 95, statements: 95 },
      },
    },
  };
});
