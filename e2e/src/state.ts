// The migrated local D1 the stack starts from. Applying the control migrations through wrangler
// takes most of a run's startup and grows with every migration, so the result is kept in the
// user's cache folder under a hash of everything it is made from, and each run gets its own copy:
// runs never write to the cached one, so they share no state.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const E2E_DIR = fileURLToPath(new URL("..", import.meta.url));
const DB_DIR = fileURLToPath(new URL("../../packages/db/", import.meta.url));
/** The control and access log databases of both regions (decision 0005). */
const DATABASES = [
  "portifact-e2e",
  "portifact-e2e-access",
  "portifact-e2e-eu",
  "portifact-e2e-access-eu",
];
/** An entry no run has used for this long is deleted when another one is built. */
const UNUSED_MS = 14 * 24 * 60 * 60 * 1000;

const run = promisify(execFile);

/** A hash of the names and contents of `files` and of `versions`. */
export function stateKey(files: readonly string[], versions: readonly string[]): string {
  const hash = createHash("sha256");
  const add = (value: string | Buffer) => hash.update(`${value.length}:`).update(value);
  for (const file of files) {
    add(basename(file));
    add(readFileSync(file));
  }
  for (const version of versions) add(version);
  return hash.digest("hex");
}

/** The SQL files wrangler applies from a migrations folder, in its order. */
export function migrationFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => join(dir, name));
}

/**
 * Copies the state cached under `key` into `target`, building it first when there is none. It is
 * built under a temporary name and renamed, so an interrupted build leaves no entry and runs that
 * start together (two worktrees) each see a complete one or build their own.
 */
export async function provideState(
  target: string,
  options: { cacheDir: string; key: string; build: (dir: string) => Promise<void> },
): Promise<void> {
  const { cacheDir, key, build } = options;
  const entry = join(cacheDir, key);
  if (!existsSync(entry)) {
    mkdirSync(cacheDir, { recursive: true });
    prune(cacheDir);
    const building = mkdtempSync(join(cacheDir, "building-"));
    try {
      await build(building);
      renameSync(building, entry);
    } catch (error) {
      rmSync(building, { recursive: true, force: true });
      // Another run finished the same entry first; any other failure is real.
      if (!existsSync(entry)) throw error;
    }
  }
  const now = new Date();
  utimesSync(entry, now, now);
  cpSync(entry, target, { recursive: true });
}

function prune(cacheDir: string): void {
  for (const name of readdirSync(cacheDir)) {
    const path = join(cacheDir, name);
    const used = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (used !== undefined && Date.now() - used > UNUSED_MS) {
      rmSync(path, { recursive: true, force: true });
    }
  }
}

/**
 * Applies every database's migrations with wrangler, at the same time. Each one gets a persist
 * folder of its own, because wrangler processes must not share one; only the database's own files
 * are kept. The other file, `metadata.sqlite`, lists scheduled alarms and is created on demand.
 */
async function applyMigrations(dir: string): Promise<void> {
  const scratch = mkdtempSync(join(dir, "wrangler-"));
  // Every run settles before the folder goes, so a failed one never deletes it under the others.
  const runs = await Promise.allSettled(
    DATABASES.map(async (database) => {
      const persist = join(scratch, database);
      await run(
        "npx",
        ["wrangler", "d1", "migrations", "apply", database, "--local", "--persist-to", persist],
        { cwd: E2E_DIR, env: { ...process.env, CI: "1" }, maxBuffer: 64 * 1024 * 1024 },
      );
      cpSync(join(persist, "v3", "d1"), join(dir, "v3", "d1"), {
        recursive: true,
        filter: (source) => !basename(source).startsWith("metadata.sqlite"),
      });
    }),
  );
  rmSync(scratch, { recursive: true, force: true });
  for (const result of runs) if (result.status === "rejected") throw result.reason;
}

/** Fills `persist` with the four databases, each with every migration applied and nothing else. */
export async function migratedState(persist: string): Promise<void> {
  const wrangler = createRequire(import.meta.url)("wrangler/package.json") as { version: string };
  const key = stateKey(
    [
      ...migrationFiles(join(DB_DIR, "migrations")),
      ...migrationFiles(join(DB_DIR, "access-migrations")),
      join(E2E_DIR, "wrangler.jsonc"),
      // How the state is built is part of what it is.
      fileURLToPath(import.meta.url),
    ],
    // wrangler pins the exact miniflare and workerd that write the files.
    [wrangler.version],
  );
  const cacheDir = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "portifact-e2e");
  await provideState(persist, { cacheDir, key, build: applyMigrations });
}
