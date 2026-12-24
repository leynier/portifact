import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  archiveName,
  binaryName,
  checksumsFile,
  compileArgs,
  hostTarget,
  selectTarget,
  TARGETS,
} from "./cli-targets.ts";

const ROOT = join(import.meta.dirname, "..");
const linux = { platform: "linux", arch: "x64", musl: false };

function target(name: string) {
  const found = TARGETS.find((t) => t.name === name);
  if (!found) throw new Error(name);
  return found;
}

describe("hostTarget", () => {
  it("maps each machine to its own target", () => {
    expect(hostTarget(linux).name).toBe("linux-x64");
    expect(hostTarget({ platform: "linux", arch: "arm64", musl: false }).name).toBe("linux-arm64");
    expect(hostTarget({ platform: "linux", arch: "x64", musl: true }).name).toBe("linux-x64-musl");
    expect(hostTarget({ platform: "linux", arch: "arm64", musl: true }).name).toBe(
      "linux-arm64-musl",
    );
    expect(hostTarget({ platform: "darwin", arch: "x64", musl: false }).name).toBe("darwin-x64");
    expect(hostTarget({ platform: "darwin", arch: "arm64", musl: false }).name).toBe(
      "darwin-arm64",
    );
    expect(hostTarget({ platform: "win32", arch: "x64", musl: false }).name).toBe("windows-x64");
    expect(hostTarget({ platform: "win32", arch: "arm64", musl: false }).name).toBe(
      "windows-arm64",
    );
  });

  it("reads musl only on Linux", () => {
    expect(hostTarget({ platform: "darwin", arch: "arm64", musl: true }).name).toBe("darwin-arm64");
  });

  it("refuses a machine with no target", () => {
    expect(() => hostTarget({ platform: "freebsd", arch: "x64", musl: false })).toThrow(
      "No CLI target for freebsd-x64",
    );
    expect(() => hostTarget({ platform: "linux", arch: "ia32", musl: true })).toThrow(
      "No CLI target for linux-ia32 (musl)",
    );
  });
});

describe("selectTarget", () => {
  it("builds this machine's target without --target", () => {
    expect(selectTarget([], linux).name).toBe("linux-x64");
  });

  it("accepts --target naming this machine's target", () => {
    expect(selectTarget(["--target", "linux-x64"], linux).name).toBe("linux-x64");
  });

  it("refuses another machine's target, because bun compile cannot cross-compile", () => {
    expect(() => selectTarget(["--target", "darwin-arm64"], linux)).toThrow(
      "this one builds linux-x64, not darwin-arm64",
    );
    expect(() => selectTarget(["--target", "linux-x64-musl"], linux)).toThrow("not linux-x64-musl");
  });

  it("refuses an unknown or missing name", () => {
    expect(() => selectTarget(["--target", "plan9-x64"], linux)).toThrow(
      'Unknown target "plan9-x64"',
    );
    expect(() => selectTarget(["--target"], linux)).toThrow('Unknown target ""');
  });
});

describe("names and arguments", () => {
  it("names Windows executables and archives apart", () => {
    expect(binaryName(target("windows-arm64"))).toBe("portifact.exe");
    expect(archiveName(target("windows-x64"))).toBe("portifact-windows-x64.zip");
    expect(binaryName(target("linux-x64-musl"))).toBe("portifact");
    expect(archiveName(target("darwin-arm64"))).toBe("portifact-darwin-arm64.tar.gz");
  });

  it("compiles ahead of time, trimmed, for the target's Bun name", () => {
    expect(compileArgs(target("linux-x64"), "main.ts", "out/portifact")).toEqual([
      "compile",
      "--no-script",
      "--trim",
      "--production",
      "--target=bun-linux-x64-baseline",
      "main.ts",
      "--outfile",
      "out/portifact",
    ]);
  });

  it("builds x64 for baseline CPUs", () => {
    for (const t of TARGETS.filter((t) => t.arch === "x64"))
      expect(t.bunTarget, t.name).toMatch(/-baseline$/);
  });
});

describe("checksumsFile", () => {
  const all = new Map(TARGETS.map((t, i) => [archiveName(t), String(i).repeat(64)]));

  it("lists every archive in the order of TARGETS", () => {
    const shuffled = new Map([...all].reverse());
    const lines = checksumsFile(shuffled).trimEnd().split("\n");
    expect(lines).toHaveLength(TARGETS.length);
    expect(lines[0]).toBe(`${"0".repeat(64)}  portifact-linux-x64.tar.gz`);
    expect(lines.map((line) => line.split("  ")[1])).toEqual(TARGETS.map(archiveName));
  });

  it("refuses a release missing a target", () => {
    const partial = new Map(all);
    partial.delete("portifact-windows-arm64.zip");
    expect(() => checksumsFile(partial)).toThrow(
      "Missing CLI archives: portifact-windows-arm64.zip",
    );
  });

  it("refuses files that are no target's archive", () => {
    const extra = new Map(all).set("portifact-linux-x64.zip", "f".repeat(64));
    expect(() => checksumsFile(extra)).toThrow(
      "Unexpected files in the release: portifact-linux-x64.zip",
    );
  });
});

describe("cli-compile.yml", () => {
  const workflow = parse(readFileSync(join(ROOT, ".github/workflows/cli-compile.yml"), "utf8"));
  const matrix: { target: string; runner: string; musl?: boolean }[] =
    workflow.jobs.compile.strategy.matrix.include;

  it("compiles every target, once", () => {
    expect(matrix.map((row) => row.target).sort()).toEqual(TARGETS.map((t) => t.name).sort());
  });

  it("builds musl targets in Alpine and the rest natively", () => {
    for (const row of matrix) expect(Boolean(row.musl), row.target).toBe(target(row.target).musl);
  });

  it("runs each target on a runner of its operating system and architecture", () => {
    const runners: Record<string, string> = {
      "ubuntu-latest": "linux-x64",
      "ubuntu-24.04-arm": "linux-arm64",
      "macos-15-intel": "darwin-x64",
      "macos-latest": "darwin-arm64",
      "windows-latest": "windows-x64",
      "windows-11-arm": "windows-arm64",
    };
    for (const row of matrix) {
      const t = target(row.target);
      expect(runners[row.runner], row.target).toBe(`${t.os}-${t.arch}`);
    }
  });

  it("is what CI and the release compile with", () => {
    for (const file of ["ci.yml", "release.yml"]) {
      const text = readFileSync(join(ROOT, ".github/workflows", file), "utf8");
      expect(text, file).toContain("uses: ./.github/workflows/cli-compile.yml");
      expect(text, file).not.toMatch(/build-cli\.ts --all|build:cli -- --all/);
    }
  });
});

describe("release.yml", () => {
  const workflows = join(ROOT, ".github/workflows");
  const release = parse(readFileSync(join(workflows, "release.yml"), "utf8"));

  it("plans the version with a dry run that reaches semantic-release", () => {
    const plan = release.jobs.plan.steps.find((step: { id?: string }) => step.id === "plan");
    expect(plan.run).toBe("npx --no -- semantic-release --dry-run");
  });

  // npx takes the word after an option it does not know (`--no`) as that option's value and then
  // reads the command's flags as npm's own: `--dry-run` never reached semantic-release, which ran a
  // real release in the plan job. Ending npx's options with `--` passes everything after it on.
  it("ends npx's own options with -- in every workflow", () => {
    for (const file of readdirSync(workflows)) {
      for (const line of readFileSync(join(workflows, file), "utf8").split("\n")) {
        const options = /\bnpx((?:\s+-\S+)*)\s+[^\s-]/.exec(line)?.[1]?.trim();
        if (options) expect(options.split(/\s+/).at(-1), `${file}: ${line.trim()}`).toBe("--");
      }
    }
  });

  // GitHub skips a job without a condition of its own when any job before it was skipped, not only
  // the ones it needs directly, and `compile` is skipped in every push that releases nothing.
  it("deploys after a successful release job, also when compile was skipped", () => {
    expect(release.jobs.deploy.needs).toBe("release");
    expect(release.jobs.deploy.if).toContain("!cancelled() && needs.release.result == 'success'");
  });
});
