import type { RegionEnv } from "@portifact/db";

/** The admin panel's bindings (apps/admin/wrangler.jsonc). */
export interface Env extends RegionEnv {
  /** The built single-page app (dist/), served only after the Access check. */
  ASSETS: Fetcher;
  /** `https://<team>.cloudflareaccess.com`: the Access tokens' issuer. */
  ACCESS_TEAM_DOMAIN?: string;
  /** The Access application's AUD tag. */
  ACCESS_AUD?: string;
  /** The emails allowed in, comma-separated. */
  ADMIN_EMAILS?: string;
  /** The dashboard's origin, for the links a notice preview shows (`https://app.portifact.com`). */
  APP_ORIGIN?: string;
  /** The artifacts' domain, for the report outcome preview's artifact origin (`portifact.dev`). */
  CONTENT_DOMAIN?: string;
}
