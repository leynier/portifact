import type { D1Migration } from "@cloudflare/vitest-plugin";

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      ACCESS_DB: D1Database;
      DB_EU: D1Database;
      ACCESS_DB_EU: D1Database;
      ASSETS: Fetcher;
      ACCESS_TEAM_DOMAIN: string;
      ACCESS_AUD: string;
      ADMIN_EMAILS: string;
      APP_ORIGIN: string;
      CONTENT_DOMAIN: string;
      ARTIFACTS: R2Bucket;
      ARTIFACTS_EU: R2Bucket;
      REGION_GUARD: string;
      TEST_MIGRATIONS: D1Migration[];
      TEST_ACCESS_MIGRATIONS: D1Migration[];
    }
  }
}
