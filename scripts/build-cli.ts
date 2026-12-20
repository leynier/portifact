// Compiles the CLI ahead of time into a standalone executable and packages it for release.
//
//   bun scripts/build-cli.ts                       build for this machine
//   bun scripts/build-cli.ts --target linux-x64    the same, failing unless this machine builds linux-x64
//   bun scripts/build-cli.ts --checksums           write SHA256SUMS for every target's archive in dist/release
//
// `bun compile` only builds for the machine it runs on, so a release builds each target on a
// runner of its own (.github/workflows/cli-compile.yml) and then writes SHA256SUMS over all of
// them. A build writes its archive and a SHA256SUMS for it alone into dist/release, after
// checking that the executable runs and prints the CLI's version.
import { readdirSync } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import cliPackage from "../packages/cli/package.json" with { type: "json" };
import {
  archiveName,
  binaryName,
  checksumsFile,
  compileArgs,
  selectTarget,
  type Target,
} from "./cli-targets.ts";

const root = join(import.meta.dir, "..");
const entry = join(root, "packages/cli/src/main.ts");
const outDir = join(root, "dist/release");
const stagingDir = join(root, "dist/staging");

function isMusl(): boolean {
  if (process.platform !== "linux") return false;
  try {
    return readdirSync("/lib").some((file) => file.startsWith("ld-musl-"));
  } catch {
    return false;
  }
}

function run(command: string[], cwd = root): string {
  const result = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "inherit" });
  if (!result.success)
    throw new Error(`${command[0]} failed (${result.signalCode ?? result.exitCode})`);
  return result.stdout.toString();
}

async function sha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

async function build(target: Target): Promise<void> {
  const binary = binaryName(target);
  const staging = join(stagingDir, target.name);
  const executable = join(staging, binary);
  await rm(outDir, { recursive: true, force: true });
  await rm(stagingDir, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  await mkdir(outDir, { recursive: true });

  const result = Bun.spawnSync([process.execPath, ...compileArgs(target, entry, executable)], {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  if (!result.success)
    throw new Error(`bun compile failed (${result.signalCode ?? result.exitCode})`);

  // The executable is this machine's, so it can run: a build that cannot start fails here,
  // not on a user's machine.
  const printed = run([executable, "--version"]).trim();
  if (printed !== cliPackage.version)
    throw new Error(`The built CLI printed "${printed}", expected "${cliPackage.version}"`);

  const archive = archiveName(target);
  const archivePath = join(outDir, archive);
  if (target.os === "windows") {
    run([
      "powershell",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `Compress-Archive -LiteralPath '${executable}' -DestinationPath '${archivePath}'`,
    ]);
  } else {
    run(["tar", "-C", staging, "-czf", archivePath, binary]);
  }
  await Bun.write(join(outDir, "SHA256SUMS"), `${await sha256(archivePath)}  ${archive}\n`);
  await rm(stagingDir, { recursive: true, force: true });
  console.log(`built ${archive} (${printed})`);
}

async function writeChecksums(): Promise<void> {
  const sums = new Map<string, string>();
  for (const file of await readdir(outDir)) {
    if (file === "SHA256SUMS") continue;
    sums.set(file, await sha256(join(outDir, file)));
  }
  await Bun.write(join(outDir, "SHA256SUMS"), checksumsFile(sums));
  console.log(`wrote ${join("dist/release", "SHA256SUMS")} for ${sums.size} archives`);
}

const args = process.argv.slice(2);
if (args.includes("--checksums")) {
  await writeChecksums();
} else {
  await build(
    selectTarget(args, { platform: process.platform, arch: process.arch, musl: isMusl() }),
  );
}
