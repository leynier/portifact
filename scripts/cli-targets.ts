// The CLI's release targets and how one is built. Pure, so it runs under Vitest on Node;
// scripts/build-cli.ts does the I/O.
//
// `bun compile` compiles ahead of time and only builds for the machine it runs on, so each
// target is built on a runner of its own (.github/workflows/cli-compile.yml), the musl ones
// inside Alpine (scripts/build-cli-musl.sh).

export type TargetOs = "linux" | "darwin" | "windows";
export type TargetArch = "x64" | "arm64";

export interface Target {
  /** The archive's name, `portifact-<name>.tar.gz` or `.zip`, which the installers download. */
  name: string;
  /** Bun's name for the target, passed as `--target`. */
  bunTarget: string;
  os: TargetOs;
  arch: TargetArch;
  musl: boolean;
}

// x64 builds use Bun's baseline targets so they run on CPUs without AVX2 (older servers and some VMs).
export const TARGETS: readonly Target[] = [
  { name: "linux-x64", bunTarget: "bun-linux-x64-baseline", os: "linux", arch: "x64", musl: false },
  { name: "linux-arm64", bunTarget: "bun-linux-arm64", os: "linux", arch: "arm64", musl: false },
  {
    name: "linux-x64-musl",
    bunTarget: "bun-linux-x64-musl-baseline",
    os: "linux",
    arch: "x64",
    musl: true,
  },
  {
    name: "linux-arm64-musl",
    bunTarget: "bun-linux-arm64-musl",
    os: "linux",
    arch: "arm64",
    musl: true,
  },
  {
    name: "darwin-x64",
    bunTarget: "bun-darwin-x64-baseline",
    os: "darwin",
    arch: "x64",
    musl: false,
  },
  { name: "darwin-arm64", bunTarget: "bun-darwin-arm64", os: "darwin", arch: "arm64", musl: false },
  {
    name: "windows-x64",
    bunTarget: "bun-windows-x64-baseline",
    os: "windows",
    arch: "x64",
    musl: false,
  },
  {
    name: "windows-arm64",
    bunTarget: "bun-windows-arm64",
    os: "windows",
    arch: "arm64",
    musl: false,
  },
];

export interface Host {
  platform: string;
  arch: string;
  /** Whether a Linux host's C library is musl (Alpine). */
  musl: boolean;
}

/** The target this machine builds, or an error naming why it builds none. */
export function hostTarget(host: Host): Target {
  const os = host.platform === "win32" ? "windows" : host.platform;
  const musl = os === "linux" && host.musl;
  const target = TARGETS.find((t) => t.os === os && t.arch === host.arch && t.musl === musl);
  if (!target)
    throw new Error(`No CLI target for ${host.platform}-${host.arch}${musl ? " (musl)" : ""}`);
  return target;
}

/**
 * The target to build from the arguments: `--target <name>` must name this machine's own
 * target, because `bun compile` cannot cross-compile; without it, this machine's target.
 */
export function selectTarget(args: readonly string[], host: Host): Target {
  const native = hostTarget(host);
  const flag = args.indexOf("--target");
  if (flag < 0) return native;
  const name = args[flag + 1] ?? "";
  const target = TARGETS.find((t) => t.name === name);
  if (!target)
    throw new Error(`Unknown target "${name}". Known: ${TARGETS.map((t) => t.name).join(", ")}`);
  if (target !== native)
    throw new Error(
      `bun compile only builds for the machine it runs on: this one builds ${native.name}, not ${target.name}. Build ${target.name} on its own runner.`,
    );
  return target;
}

export function binaryName(target: Target): string {
  return target.os === "windows" ? "portifact.exe" : "portifact";
}

export function archiveName(target: Target): string {
  return `portifact-${target.name}.${target.os === "windows" ? "zip" : "tar.gz"}`;
}

/**
 * The `bun compile` arguments: ahead of time, with the Bun and Node.js APIs the CLI never
 * calls trimmed away. `--no-script` keeps a "compile" script in package.json from running
 * instead.
 */
export function compileArgs(target: Target, entry: string, outfile: string): string[] {
  return [
    "compile",
    "--no-script",
    "--trim",
    "--production",
    `--target=${target.bunTarget}`,
    entry,
    "--outfile",
    outfile,
  ];
}

/**
 * The SHA256SUMS file for a release: one line per archive, every target present, in the
 * order of TARGETS so the file is the same whichever runner finished first.
 */
export function checksumsFile(sums: ReadonlyMap<string, string>): string {
  const missing = TARGETS.map(archiveName).filter((archive) => !sums.has(archive));
  if (missing.length > 0) throw new Error(`Missing CLI archives: ${missing.join(", ")}`);
  const extra = [...sums.keys()].filter(
    (archive) => !TARGETS.some((t) => archiveName(t) === archive),
  );
  if (extra.length > 0) throw new Error(`Unexpected files in the release: ${extra.join(", ")}`);
  return `${TARGETS.map((t) => `${sums.get(archiveName(t))}  ${archiveName(t)}`).join("\n")}\n`;
}
