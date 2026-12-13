// portifact.com and www.portifact.com: the landing page, the legal pages, the MCP
// compatibility page and the installer redirects.
import { DEFAULT_LOCALE, LOCALE_CODES } from "@portifact/contracts/locales";
import { Hono } from "hono";
import { publicGalleryRoutes } from "./api/gallery.ts";
import { AUTH_PAGES, DASHBOARD_PAGE, PAGE_CSP } from "./app-host.ts";
import type { Env } from "./env.ts";
import { languageRedirect, sitePageLocale } from "./site-language.ts";

const REPO = "leynier/portifact";
export const SITE_HOST = "portifact.com";

/** Installer scripts are attached to every GitHub release; the latest one is always current. */
const installers: Record<string, string> = {
  "/install": "install.sh",
  "/install.ps1": "install.ps1",
};

/** The dashboard and auth pages share the static assets but are only served on the app host. */
const appOnlyPaths = new Set<string>(
  [...AUTH_PAGES, DASHBOARD_PAGE].flatMap((page) => [page, `${page}.html`]),
);

/**
 * The Terms of Service, Privacy Policy, Acceptable Use Policy and Data Processing Addendum, built
 * by apps/web.
 */
export const LEGAL_PAGES = ["/terms", "/privacy", "/acceptable-use", "/dpa"] as const;

/** Static documents served like the legal pages: the MCP compatibility matrix (plan section 17). */
export const DOCUMENT_PAGES = [
  ...LEGAL_PAGES,
  "/explore",
  "/mcp-compatibility",
  "/connect",
] as const;

/**
 * The same documents in every other language, under the language's prefix (`/es/terms`), as
 * apps/web prerenders them (src/i18n/site.ts). The landing in each language (`/es/`) is a
 * static asset like the English one.
 */
export const LOCALIZED_DOCUMENT_PAGES = LOCALE_CODES.filter(
  (locale) => locale !== DEFAULT_LOCALE,
).flatMap((locale) => DOCUMENT_PAGES.map((page) => `/${locale.toLowerCase()}${page}`));

/**
 * Files for agents and crawlers, built by apps/web: the agent skill, llms.txt, and the sitemap and
 * robots.txt drawn from the site's pages (src/i18n/site.ts). Only portifact.com serves them.
 */
export const MACHINE_FILES: Readonly<Record<string, string>> = {
  "/skill.md": "text/markdown; charset=utf-8",
  "/llms.txt": "text/plain; charset=utf-8",
  "/robots.txt": "text/plain; charset=utf-8",
  "/sitemap.xml": "application/xml; charset=utf-8",
};

/** The licenses and notices of the open source software Portifact ships. */
export const THIRD_PARTY_NOTICES_PATH = "/third-party-notices";

/**
 * Static documents with no script: the strict page policy, never framed, and revalidated on
 * every visit so a new version shows at once.
 */
function legalPage(asset: Response): Response {
  const response = new Response(asset.body, asset);
  response.headers.set("Content-Security-Policy", PAGE_CSP);
  response.headers.set("Cache-Control", "no-cache");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return response;
}

export function createSite() {
  const site = new Hono<{ Bindings: Env }>();

  // Serve everything from the apex domain so links, cookies and caches have one origin.
  site.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    if (url.hostname === `www.${SITE_HOST}`) {
      url.hostname = SITE_HOST;
      return c.redirect(url.toString(), 301);
    }
    await next();
  });

  // A visitor who chose a language is sent to the page in it (src/site-language.ts). The pages
  // themselves then depend on the cookie too, so caches keep one copy per cookie.
  site.use("*", async (c, next) => {
    const redirect = languageRedirect(c.req.raw);
    if (redirect) return redirect;
    await next();
    if (!sitePageLocale(new URL(c.req.url).pathname)) return;
    c.res = new Response(c.res.body, c.res);
    c.res.headers.append("Vary", "Cookie");
  });

  for (const [path, asset] of Object.entries(installers)) {
    site.get(path, (c) => {
      c.header("Cache-Control", "no-store");
      return c.redirect(`https://github.com/${REPO}/releases/latest/download/${asset}`, 302);
    });
  }

  publicGalleryRoutes(site);
  for (const page of [...DOCUMENT_PAGES, ...LOCALIZED_DOCUMENT_PAGES]) {
    site.get(page, async (c) =>
      legalPage(await c.env.ASSETS.fetch(new Request(new URL(page, c.req.url)))),
    );
  }

  for (const [path, type] of Object.entries(MACHINE_FILES)) {
    site.get(path, async (c) => {
      const asset = await c.env.ASSETS.fetch(new Request(new URL(path, c.req.url)));
      if (!asset.ok) return c.text("Not found", 404);
      const response = legalPage(asset);
      response.headers.set("Content-Type", type);
      return response;
    });
  }

  // The notices are plain text built from third-party-notices.md (`bun run notices`).
  site.get(THIRD_PARTY_NOTICES_PATH, async (c) => {
    const asset = await c.env.ASSETS.fetch(
      new Request(new URL("/third-party-notices.txt", c.req.url)),
    );
    if (!asset.ok) return c.text("Not found", 404);
    const response = legalPage(asset);
    response.headers.set("Content-Type", "text/plain; charset=utf-8");
    return response;
  });

  site.all("*", async (c): Promise<Response> => {
    const path = new URL(c.req.url).pathname.replace(/\/+$/, "");
    if (appOnlyPaths.has(path)) return c.text("Not found", 404);
    return c.env.ASSETS.fetch(c.req.raw);
  });

  return site;
}
