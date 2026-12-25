// The app and content Workers run beside the default databases (docs/releasing.md, "Worker
// placement"). Cloudflare moves only the `fetch` of a Worker's default entrypoint, empties
// `ctx.props` on a moved request, and keeps `request.cf` about the place the request entered, so
// neither Worker may come to depend on them without a decision.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const PLACED = ["app", "content"];
const LEFT_BY_PLACEMENT = /\bctx\.props\b|\bWorkerEntrypoint\b|\b(?:request|req|raw)\.cf\b/;

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name))
    .map((name) => join(dir, name));
}

describe("where the Workers run", () => {
  it("places the app and content Workers in one region, and no other", () => {
    const placements = readdirSync(join(ROOT, "apps"))
      .filter((app) => app !== "web")
      .map((app) => {
        const config = read(`apps/${app}/wrangler.jsonc`);
        return [app, config.match(/^ {2}"placement": \{ "region": "([^"]+)" \},$/m)?.[1]];
      });
    const region = "aws:us-west-2";
    expect(placements.filter(([, value]) => value)).toEqual(PLACED.map((app) => [app, region]));
  });

  it("depends on nothing a moved request loses", () => {
    const files = [...PLACED.map((app) => `apps/${app}/src`), "packages/services/src"];
    expect(files.flatMap(sources).filter((file) => LEFT_BY_PLACEMENT.test(read(file)))).toEqual([]);
    for (const lost of ["ctx.props.user", "extends WorkerEntrypoint<Env>", "request.cf?.colo"]) {
      expect(lost).toMatch(LEFT_BY_PLACEMENT);
    }
  });
});
