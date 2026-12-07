// The portifact-admin Worker (decision 0030): the operator's admin panel at
// admin.portifact.com. Every request, the app's files included, passes the Cloudflare Access
// check first (./access.ts); anything that fails it gets one 403 body and a log line with only
// the reason's enum. Then `/api/` answers JSON from the admin services and everything else is
// the single-page app from the assets binding.
import { BACKGROUND } from "@portifact/contracts";
import { THEME_SCRIPT_HASH } from "@portifact/contracts/theme";
import { regionsFromEnv, withRequestContext } from "@portifact/db";
import { errorLabel, logEvent } from "@portifact/domain";
import type { SsoFetch } from "@portifact/services";
import { verifyAccess } from "./access.ts";
import { apiError, handleApi } from "./api.ts";
import type { Env } from "./env.ts";

/**
 * The panel's page policy: only its own scripts, styles and API, never framed, and no other
 * origin. The one inline script is the theme script, allowed by its exact hash.
 */
export const ADMIN_CSP = [
  "default-src 'none'",
  `script-src 'self' ${THEME_SCRIPT_HASH}`,
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "connect-src 'self'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-robots-tag": "noindex, nofollow",
};

function secured(response: Response, page: boolean): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) headers.set(name, value);
  if (page) {
    headers.set("content-security-policy", ADMIN_CSP);
    // The app's shell names nothing, but a page is never cached by anyone else.
    headers.set("cache-control", "no-store");
  }
  return new Response(response.body, { status: response.status, headers });
}

export interface AdminDeps {
  /** Fetches the Access team's keys; the platform's fetch in production. */
  fetch: SsoFetch;
  now(): number;
}

export function createAdminWorker(deps: AdminDeps) {
  return {
    async fetch(request: Request, env: Env): Promise<Response> {
      const now = deps.now();
      const verdict = await verifyAccess(request, env, deps.fetch, now);
      if (!verdict.ok) {
        const { reason } = verdict;
        logEvent("warn", "admin_refused", { reason });
        return secured(apiError(403, "forbidden", "Forbidden."), false);
      }
      const url = new URL(request.url);
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
        // The panel's own pages only: no other site can make the operator's browser ask.
        if (request.headers.get("sec-fetch-site") !== "same-origin") {
          return secured(apiError(403, "forbidden", "Forbidden."), false);
        }
        try {
          // The operator answers no client of a workspace: request policies never bind it.
          const regions = regionsFromEnv(withRequestContext(env, BACKGROUND));
          const context = {
            regions,
            email: verdict.email,
            issuedAt: verdict.issuedAt,
            origins: {
              app: env.APP_ORIGIN ?? "https://app.portifact.com",
              content: env.CONTENT_DOMAIN ?? "portifact.dev",
            },
            now,
          };
          return secured(await handleApi(request, context), false);
        } catch (error) {
          logEvent("error", "admin_failed", { error: errorLabel(error) });
          return secured(apiError(500, "internal", "Something went wrong."), false);
        }
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return secured(apiError(405, "method_not_allowed", "Method not allowed."), false);
      }
      return secured(await env.ASSETS.fetch(request), true);
    },
  };
}

export default createAdminWorker({
  fetch: (input, init) => fetch(input, init),
  now: () => Date.now(),
});
