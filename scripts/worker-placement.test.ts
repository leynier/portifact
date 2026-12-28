// The app and content Workers run beside the default databases (docs/releasing.md, "Worker
// placement"). Cloudflare moves only the `fetch` of a Worker's default entrypoint, empties
// `ctx.props` on a moved request, and keeps `request.cf` about the place the request entered, so
// neither Worker may come to depend on them without a decision.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseJsonc } from "./jsonc.ts";

const ROOT = join(import.meta.dirname, "..");
/** Google's region in Dallas, where production's default databases answer from. */
const PLACEMENT = { region: "gcp:us-south1" };
const PLACED = ["apps/app/src", "apps/content/src"];

/**
 * The bare words, however the value is reached (`request.cf`, `const { cf } = request`,
 * `executionCtx.props`): no source of the two Workers has another use for them today. A header
 * (`cf-connecting-ip`) and a model name (`@cf/...`) are not the word.
 */
const LEFT_BY_PLACEMENT =
  /(?<![@\w-])cf(?![\w-])|\bprops\b|\bWorkerEntrypoint\b|\b[cC]tx\.exports\b/;

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** Every `placement` of a configuration, its environments' included. */
export function placementsIn(value: unknown): unknown[] {
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    key === "placement" ? [inner] : placementsIn(inner),
  );
}

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => join(dir, name));
}

describe("where the Workers run", () => {
  it("places the app and content Workers in one region, and no other in any way", () => {
    const configs = readdirSync(join(ROOT, "apps")).flatMap((app) =>
      readdirSync(join(ROOT, "apps", app))
        .filter((name) => /^([a-z.]*\.)?wrangler\.jsonc$/.test(name))
        .map((name) => `apps/${app}/${name}`),
    );
    const placed = configs
      .map((config) => [config, placementsIn(parseJsonc(read(config)))] as const)
      .filter(([, placements]) => placements.length > 0);
    expect(configs).toContain("apps/jobs/wrangler.jsonc");
    expect(placed).toEqual([
      ["apps/app/wrangler.jsonc", [PLACEMENT]],
      ["apps/content/wrangler.jsonc", [PLACEMENT]],
    ]);
  });

  it("finds a placement of any kind, at any depth", () => {
    expect(placementsIn(parseJsonc('{"placement": {"mode": "smart"}}'))).toEqual([
      { mode: "smart" },
    ]);
    expect(placementsIn({ env: { x: { placement: PLACEMENT } } })).toEqual([PLACEMENT]);
    expect(placementsIn({ name: "placement" })).toEqual([]);
  });

  it("depends on nothing a moved request loses", () => {
    // The browser's packages never run in a Worker, and React's props are theirs.
    const packages = readdirSync(join(ROOT, "packages"))
      .filter((name) => !["bridge", "cli", "ui"].includes(name))
      .map((name) => `packages/${name}/src`)
      .filter((dir) => existsSync(join(ROOT, dir)));
    expect(packages).toContain("packages/services/src");
    const files = [...PLACED, ...packages].flatMap(sources);
    expect(files.filter((file) => LEFT_BY_PLACEMENT.test(read(file)))).toEqual([]);
  });

  it.each([
    "request.cf?.colo",
    "const { cf } = request",
    'request["cf"]',
    "ctx.props.user",
    "c.executionCtx.props",
    "const { props } = ctx",
    "class Admin extends WorkerEntrypoint<Env> {}",
    "ctx.exports.Admin",
  ])("knows %s as something a moved request loses", (source) => {
    expect(source).toMatch(LEFT_BY_PLACEMENT);
  });

  it.each(['headers.get("cf-connecting-ip")', '"@cf/baai/bge-m3"', "properties"])(
    "leaves %s alone",
    (source) => {
      expect(source).not.toMatch(LEFT_BY_PLACEMENT);
    },
  );
});
