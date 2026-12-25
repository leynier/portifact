// What the compiled CLI carries. Each schema in it is built every time a command starts, so a
// module no command uses slows down all of them: `"sideEffects": false` in packages/contracts and
// packages/domain is what lets the bundler leave them out.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

interface Metafile {
  outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }>;
}

it("leaves out the modules no command uses", () => {
  const folder = mkdtempSync(join(tmpdir(), "portifact-cli-bundle-"));
  try {
    const metafile = join(folder, "meta.json");
    execFileSync(
      "bun",
      [
        "build",
        "src/main.ts",
        "--target=bun",
        "--minify",
        `--outfile=${join(folder, "main.js")}`,
        `--metafile=${metafile}`,
      ],
      { cwd: join(import.meta.dirname, ".."), stdio: "pipe" },
    );
    const { outputs } = JSON.parse(readFileSync(metafile, "utf8")) as Metafile;
    const modules = Object.values(outputs).flatMap(({ inputs }) =>
      Object.entries(inputs)
        .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
        .map(([path]) => path.replace(/^.*(?=(?:contracts|domain)\/src\/)/, "")),
    );

    expect(modules).toContain("contracts/src/core.ts");
    expect(modules).toContain("domain/src/files.ts");
    // The server's own areas: the admin panel, the MCP tools, budgets and plans.
    for (const unused of [
      "contracts/src/admin.ts",
      "contracts/src/mcp.ts",
      "domain/src/budget.ts",
      "domain/src/plans.ts",
    ]) {
      expect(modules).not.toContain(unused);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
