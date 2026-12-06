// The admin panel's Worker (decision 0030) must be reachable only through Cloudflare Access at
// admin.portifact.com: a workers.dev or preview URL, or any other route, would reach it without
// passing Access. The Worker checks the Access token itself too, but this keeps the first wall in
// place, and keeps invocation logs (which record request URLs) off.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const CONFIG = "apps/admin/wrangler.jsonc";

/** The configuration as JSON: comments removed, outside strings only. */
export function parseJsonc(text: string): Record<string, unknown> {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] as string;
    if (inString) {
      out += char;
      if (char === "\\") {
        out += text[i + 1] ?? "";
        i += 1;
      } else if (char === '"') {
        inString = false;
      }
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i += 1;
      out += "\n";
    } else {
      out += char;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1")) as Record<string, unknown>;
}

/** What makes a configuration reachable outside Access; empty when nothing does. */
export function accessBypasses(config: Record<string, unknown>): string[] {
  const found: string[] = [];
  if (config.workers_dev !== false) found.push("workers_dev");
  if (config.preview_urls !== false) found.push("preview_urls");
  const routes = Array.isArray(config.routes) ? config.routes : [];
  const only = { pattern: "admin.portifact.com", custom_domain: true };
  if (routes.length !== 1 || JSON.stringify(routes[0]) !== JSON.stringify(only)) {
    found.push("routes");
  }
  if (config.route !== undefined) found.push("route");
  return found;
}

const config = () => parseJsonc(readFileSync(join(ROOT, CONFIG), "utf8"));

describe("the admin Worker's configuration", () => {
  it("is reachable only at admin.portifact.com, behind Access", () => {
    expect(accessBypasses(config())).toEqual([]);
  });

  it("fails when a workers.dev or preview URL, or another route, is turned on", () => {
    const base = config();
    expect(accessBypasses({ ...base, workers_dev: true })).toEqual(["workers_dev"]);
    const { workers_dev: _w, ...withoutWorkersDev } = base;
    expect(accessBypasses(withoutWorkersDev)).toEqual(["workers_dev"]);
    expect(accessBypasses({ ...base, preview_urls: true })).toEqual(["preview_urls"]);
    expect(
      accessBypasses({
        ...base,
        routes: [...(base.routes as unknown[]), { pattern: "admin.portifact.dev/*" }],
      }),
    ).toEqual(["routes"]);
    expect(accessBypasses({ ...base, route: "x.portifact.com/*" })).toEqual(["route"]);
  });

  it("checks every asset in the Worker first and logs no request URL", () => {
    const parsed = config();
    expect(parsed.assets).toMatchObject({ run_worker_first: true, binding: "ASSETS" });
    expect(parsed.observability).toMatchObject({ logs: { invocation_logs: false } });
  });

  it("trusts the one Access application and allows only the operator", () => {
    expect(config().vars).toEqual({
      ACCESS_TEAM_DOMAIN: "https://leynier.cloudflareaccess.com",
      ACCESS_AUD: "78661118f0d376bb76a195d39c9eee0e90b54f77a9dde2d9ae6fd3f8637886d6",
      ADMIN_EMAILS: "leynier41@gmail.com",
      APP_ORIGIN: "https://app.portifact.com",
      CONTENT_DOMAIN: "portifact.dev",
    });
  });

  it("is deployed by the release workflow, and checked to need Access", () => {
    const release = readFileSync(join(ROOT, ".github/workflows/release.yml"), "utf8");
    expect(release).toMatch(/working-directory: apps\/admin\n\s+run: npx wrangler deploy\n/);
    expect(release).toContain("https://admin.portifact.com/api/me");
  });
});
