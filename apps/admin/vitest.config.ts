import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// The Worker's tests, in workerd with every region's databases (decision 0005) and the region
// guard strict. The app's files are a stand-in binding, so the tests never need the build. The
// Access application is a test one: the tests sign tokens with a local key pair and serve its
// public half through an injected fetcher, never Cloudflare.
export default defineConfig(async () => {
  const migrations = await readD1Migrations(
    fileURLToPath(new URL("../../packages/db/migrations", import.meta.url)),
  );
  const accessMigrations = await readD1Migrations(
    fileURLToPath(new URL("../../packages/db/access-migrations", import.meta.url)),
  );
  return {
    plugins: [
      cloudflareTest({
        miniflare: {
          compatibilityDate: "2026-08-01",
          compatibilityFlags: ["nodejs_compat"],
          d1Databases: ["DB", "ACCESS_DB", "DB_EU", "ACCESS_DB_EU"],
          r2Buckets: ["ARTIFACTS", "ARTIFACTS_EU"],
          // No test reaches the network: the Worker's own fetch (the production key fetcher)
          // gets this answer instead of Cloudflare's.
          outboundService: () => new Response("offline", { status: 503 }),
          serviceBindings: {
            ASSETS: () =>
              new Response("<!doctype html><title>Portifact admin</title>", {
                headers: { "content-type": "text/html" },
              }),
          },
          bindings: {
            ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com",
            ACCESS_AUD: "a".repeat(64),
            ADMIN_EMAILS: "ops@example.com",
            APP_ORIGIN: "https://app.portifact.com",
            CONTENT_DOMAIN: "portifact.dev",
            REGION_GUARD: process.env.REGION_GUARD ?? "strict",
            TEST_MIGRATIONS: migrations,
            TEST_ACCESS_MIGRATIONS: accessMigrations,
          },
        },
      }),
    ],
    test: {
      testTimeout: 30_000,
      hookTimeout: 30_000,
      include: ["test/**/*.test.ts"],
      setupFiles: ["./test/apply-migrations.ts"],
      coverage: {
        provider: "istanbul" as const,
        reporter: ["text", "json-summary"],
        include: ["src/worker/**/*.ts"],
        thresholds: { lines: 95, branches: 90, functions: 95, statements: 95 },
      },
    },
  };
});
