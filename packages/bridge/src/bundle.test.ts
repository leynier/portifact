// What the bridge's bundle carries. Every framed page in the viewer downloads and runs it, so a
// schema of another area in it is paid by every reader: `"sideEffects": false` in
// packages/contracts is what lets the bundler leave them out.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** 39.5 KB when written. Before raising it, look at what the bundle gained. */
const MAX_GZIP_BYTES = 46_000;

interface Metafile {
  outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }>;
}

let folder: string;
let script: string;
let modules: string[];

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "portifact-bridge-"));
  const outfile = join(folder, "bridge.js");
  const metafile = join(folder, "meta.json");
  // The options of scripts/build.ts, which writes to `dist` and so cannot run here.
  execFileSync(
    "bun",
    [
      "build",
      "src/entry.ts",
      "--target=browser",
      "--format=iife",
      "--minify",
      `--outfile=${outfile}`,
      `--metafile=${metafile}`,
    ],
    { cwd: join(import.meta.dirname, ".."), stdio: "pipe" },
  );
  script = readFileSync(outfile, "utf8");
  const { outputs } = JSON.parse(readFileSync(metafile, "utf8")) as Metafile;
  modules = Object.values(outputs).flatMap(({ inputs }) =>
    Object.entries(inputs)
      .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
      .map(([path]) => path),
  );
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("the bridge's bundle", () => {
  it("holds only the contracts a message uses", () => {
    const contracts = modules
      .filter((path) => path.includes("contracts/src/"))
      .map((path) => path.slice(path.lastIndexOf("/") + 1));

    expect(contracts.sort()).toEqual(["anchors.ts", "limits.ts"]);
  });

  it("stays small", () => {
    expect(gzipSync(script).length).toBeLessThan(MAX_GZIP_BYTES);
  });
});
