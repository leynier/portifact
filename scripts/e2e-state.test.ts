import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { migrationFiles, provideState, stateKey } from "../e2e/src/state.ts";

// The e2e stack starts from a cached, already migrated database (e2e/src/state.ts). A stale entry
// would test an old schema, and a shared one would let two runs see each other's rows.
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pf-e2e-state-test-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("stateKey", () => {
  const key = (version = "4.0.0") => stateKey(migrationFiles(join(root, "migrations")), [version]);
  const migration = (name: string, sql: string) =>
    writeFileSync(join(root, "migrations", name), sql);
  beforeEach(() => {
    mkdirSync(join(root, "migrations"));
    migration("0000_a.sql", "CREATE TABLE a (id);");
    migration("0001_b.sql", "CREATE TABLE b (id);");
  });

  it("stays the same for the same files", () => {
    expect(key()).toBe(key());
  });

  it("changes with a new, edited, renamed or removed migration and with the version", () => {
    const keys = [key(), key("4.0.1")];
    migration("0002_c.sql", "CREATE TABLE c (id);");
    keys.push(key());
    migration("0001_b.sql", "CREATE TABLE b (id, name);");
    keys.push(key());
    rmSync(join(root, "migrations", "0002_c.sql"));
    keys.push(key());
    rmSync(join(root, "migrations", "0001_b.sql"));
    migration("0001_renamed.sql", "CREATE TABLE b (id, name);");
    keys.push(key());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("tells apart the same bytes split differently between files", () => {
    const before = key();
    migration("0000_a.sql", "CREATE TABLE a (id);CREATE");
    migration("0001_b.sql", " TABLE b (id);");
    expect(key()).not.toBe(before);
  });
});

describe("provideState", () => {
  const cacheDir = () => join(root, "cache");
  let builds = 0;
  const build = async (dir: string) => {
    builds += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    writeFileSync(join(dir, "db.sqlite"), "migrated");
  };
  const provide = async (name: string, key = "k1", how = build) => {
    const target = join(root, name);
    await provideState(target, { cacheDir: cacheDir(), key, build: how });
    return join(target, "db.sqlite");
  };
  beforeEach(() => {
    builds = 0;
  });

  it("builds once per key and gives every run its own copy", async () => {
    const first = await provide("one");
    writeFileSync(first, "rows of the first run");
    const second = await provide("two");
    expect(readFileSync(second, "utf8")).toBe("migrated");
    expect(readFileSync(first, "utf8")).toBe("rows of the first run");
    expect(builds).toBe(1);
    await provide("three", "k2");
    expect(builds).toBe(2);
  });

  it("gives runs that start together a complete state each and keeps one entry", async () => {
    const files = await Promise.all(["one", "two", "three"].map((name) => provide(name)));
    expect(files.map((file) => readFileSync(file, "utf8"))).toEqual(Array(3).fill("migrated"));
    expect(readdirSync(cacheDir())).toEqual(["k1"]);
  });

  it("reports a failed build and leaves nothing behind", async () => {
    const failing = async (dir: string) => {
      writeFileSync(join(dir, "db.sqlite"), "half");
      throw new Error("migration failed");
    };
    await expect(provide("one", "k1", failing)).rejects.toThrow("migration failed");
    expect(readdirSync(cacheDir())).toEqual([]);
    expect(readFileSync(await provide("two"), "utf8")).toBe("migrated");
  });

  it("deletes entries unused for two weeks when it builds a new one", async () => {
    await provide("one", "old");
    await provide("two", "recent");
    const past = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
    utimesSync(join(cacheDir(), "old"), past, past);
    await provide("three", "new");
    expect(readdirSync(cacheDir()).sort()).toEqual(["new", "recent"]);
  });
});
