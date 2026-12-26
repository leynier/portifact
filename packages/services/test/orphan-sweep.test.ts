// The orphan sweep walks `objects` in pages from a cursor (packages/services/src/maintenance.ts).
// It deletes people's bytes, so it is held to the sweep it replaced, kept here as the oracle: it
// releases nothing that sweep would not release at that moment and misses nothing it would find,
// while an idle run reads a bounded number of rows whatever the size of the table.
import { env } from "cloudflare:test";
import { aliasBinding, type RegionalDb, regionsFromEnv, schema } from "@portifact/db";
import { and, eq, notExists, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  ORPHAN_SWEEP_CAPS,
  orphanPage,
  releaseOrphans,
  sweepOrphanObjects,
} from "../src/maintenance.ts";
import { NOW, racing } from "./fixtures.ts";

const CURSOR = "orphan_objects";
const regions = () => regionsFromEnv(env);
const stores = {
  default: { d1: env.DB, bucket: env.ARTIFACTS, db: () => regions().get("default").db },
  eu: { d1: env.DB_EU, bucket: env.ARTIFACTS_EU, db: () => regions().get("eu").db },
};
type Store = (typeof stores)["default"];
const main = stores.default;

/** The orphans exactly as the whole-table sweep chose them. */
function oldOrphans(db: RegionalDb, limit: number) {
  return db
    .select({ ownerId: schema.objects.ownerId, sha256: schema.objects.sha256 })
    .from(schema.objects)
    .where(
      notExists(
        db
          .select({ one: sql`1` })
          .from(schema.versionFiles)
          .where(
            and(
              eq(schema.versionFiles.ownerId, schema.objects.ownerId),
              eq(schema.versionFiles.sha256, schema.objects.sha256),
            ),
          ),
      ),
    )
    .limit(limit);
}

/** A small seeded generator, so a failure is repeatable. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const keyOf = (row: { ownerId: string; sha256: string }) => row.ownerId + row.sha256;
const sha = (n: number) => n.toString(16).padStart(64, "0");

/** One version every manifest entry of these tests belongs to. */
async function base({ d1 }: Store) {
  await d1.batch([
    d1.prepare(
      `insert into artifacts (id, owner_id, type, name, state, created_at, updated_at) values ('orphansite', 'u_base', 'site', 'Plan', 'draft', ${NOW}, ${NOW})`,
    ),
    d1.prepare(
      `insert into versions (id, artifact_id, number, author_id, entrypoint, published_bytes, created_at) values ('ver_base', 'orphansite', 1, 'u_base', 'index.html', 1, ${NOW})`,
    ),
  ]);
}

async function reference({ d1 }: Store, ownerId: string, sha256: string) {
  await d1
    .prepare(
      "insert or ignore into version_files (version_id, kind, path, owner_id, sha256, size, content_type) values ('ver_base', 'published', ?1 || ?2, ?1, ?2, 1, 'text/html')",
    )
    .bind(ownerId, sha256)
    .run();
}

async function addObject(
  store: Store,
  row: { ownerId: string; sha256: string; size?: number; state?: "pending" | "verified" },
  r2Key = `objects/${row.ownerId}/${row.sha256}`,
) {
  const { ownerId, sha256, size = 10, state = "verified" } = row;
  await store.bucket.put(r2Key, "x");
  await store.d1.batch([
    store.d1
      .prepare(
        "insert into account_usage (owner_id, month_started_at, updated_at) values (?, 0, 0) on conflict do nothing",
      )
      .bind(ownerId),
    store.d1
      .prepare("update account_usage set stored_bytes = stored_bytes + ? where owner_id = ?")
      .bind(state === "verified" ? size : 0, ownerId),
    store.d1
      .prepare(
        "insert into objects (owner_id, sha256, size, r2_key, state, created_at) values (?, ?, ?, ?, ?, ?)",
      )
      .bind(ownerId, sha256, size, r2Key, state, NOW),
  ]);
}

/** `count` referenced objects, spread over owners, in one statement per table. */
async function seedReferenced({ d1 }: Store, count: number) {
  const rows = `with recursive s(i) as (select 1 union all select i + 1 from s where i < ${count})`;
  const owner = "'u_' || printf('%05d', i / 40)";
  const hash = "printf('%064x', i)";
  await d1.batch([
    d1.prepare(
      `insert into objects (owner_id, sha256, size, r2_key, state, created_at) ${rows} select ${owner}, ${hash}, 10, 'k' || i, 'verified', ${NOW} from s`,
    ),
    d1.prepare(
      `insert into version_files (version_id, kind, path, owner_id, sha256, size, content_type) ${rows} select 'ver_base', 'published', 'f' || i, ${owner}, ${hash}, 10, 'text/html' from s`,
    ),
  ]);
}

async function cursor({ d1 }: Store = main) {
  const row = await d1
    .prepare("select cursor from maintenance_cursors where name = ?")
    .bind(CURSOR)
    .first<{ cursor: string }>();
  return row?.cursor ?? null;
}

async function setCursor(value: string) {
  await main.d1
    .prepare(
      "insert or replace into maintenance_cursors (name, cursor, pass_started_at, updated_at) values (?, ?, 0, 0)",
    )
    .bind(CURSOR, value)
    .run();
}

async function objects({ d1 }: Store = main) {
  const { results } = await d1
    .prepare("select owner_id as ownerId, sha256, r2_key as r2Key from objects order by 1, 2")
    .all<{ ownerId: string; sha256: string; r2Key: string }>();
  return results;
}

/** Everything a release touches, to compare two stores or a store with itself. */
async function contents(store: Store) {
  const usage = await store.d1
    .prepare("select owner_id, stored_bytes from account_usage order by 1")
    .all();
  const jobs = await store.d1.prepare("select topic, payload from outbox order by id").all();
  return {
    objects: await objects(store),
    usage: usage.results,
    jobs: jobs.results,
    keys: (await store.bucket.list()).objects.map((object) => object.key).sort(),
  };
}

/** A handle that adds up the rows D1 read and counts its calls. */
function metered() {
  const total = { read: 0, calls: 0 };
  const real = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args));
        if (property === "raw") {
          return async () => {
            const result = await target.all<Record<string, unknown>>();
            total.calls += 1;
            total.read += result.meta.rows_read;
            return result.results.map((row) => Object.values(row));
          };
        }
        if (property === "run") {
          return async () => {
            const result = await target.run();
            total.calls += 1;
            total.read += result.meta.rows_read;
            return result;
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    real.set(proxy, statement);
    return proxy;
  };
  const binding = new Proxy(env.DB, {
    get(target, property) {
      if (property === "prepare") return (query: string) => wrap(target.prepare(query));
      if (property === "batch") {
        return async (statements: D1PreparedStatement[]) => {
          const results = await target.batch(statements.map((s) => real.get(s) ?? s));
          total.calls += 1;
          for (const result of results) total.read += result.meta.rows_read;
          return results;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const db = regionsFromEnv({ ...env, DB: aliasBinding(binding, env.DB) }).get("default").db;
  return { db, total };
}

beforeEach(async () => {
  for (const store of Object.values(stores)) {
    const listed = await store.bucket.list();
    if (listed.objects.length > 0) await store.bucket.delete(listed.objects.map((o) => o.key));
    await store.d1.batch(
      [
        "version_files",
        "versions",
        "artifacts",
        "objects",
        "account_usage",
        "outbox",
        "maintenance_cursors",
      ].map((table) => store.d1.prepare(`delete from ${table}`)),
    );
    await base(store);
  }
});

describe("what an idle orphan sweep reads", () => {
  const perRun = ORPHAN_SWEEP_CAPS.pageSize * ORPHAN_SWEEP_CAPS.maxPages;

  it.each([
    { count: 100, calls: 1 },
    { count: 1_900, calls: 1 },
    { count: 9_000, calls: 5 },
    // Ten pages and the cursor's save.
    { count: perRun + 10_000, calls: 11 },
  ])("is bounded with $count objects", async ({ count, calls }) => {
    await seedReferenced(main, count);
    const { db, total } = metered();
    expect(await sweepOrphanObjects(db, env.ARTIFACTS, NOW)).toEqual({ processed: 0 });
    // An object and its probe each, and the cursor's few reads.
    expect(total.read).toBeLessThanOrEqual(2 * Math.min(count, perRun) + 10);
    expect(total.calls).toBe(calls);
    // A table the run read whole leaves no cursor: the next run reads it whole again.
    expect(await cursor()).toBe(count > perRun ? `u_00500${sha(perRun)}` : null);
    expect((await objects()).length).toBe(count);
  });

  it("seeks the primary key from the cursor and never sorts the table", async () => {
    for (const until of [null, `u_9${sha(9)}`]) {
      const query = orphanPage(main.db(), sql`${`u_1${sha(1)}`}`, until, 5).toSQL();
      const { results } = await env.DB.prepare(`explain query plan ${query.sql}`)
        .bind(...query.params)
        .all<{ detail: string }>();
      const plan = results.map((row) => row.detail).join("\n");
      expect(plan).toMatch(/SEARCH objects USING .*INDEX \S+ \(\(owner_id,sha256\)>/);
      expect(plan).toMatch(/SEARCH version_files USING COVERING INDEX version_files_object_idx/);
      expect(plan).not.toMatch(/SCAN (objects|version_files)/);
    }
  });
});

describe("a table one run reads whole", () => {
  it("is swept as before: every run sees every object, wherever the cursor is", async () => {
    for (let i = 0; i < 8; i += 1) {
      await addObject(main, { ownerId: "u_m", sha256: sha(i) });
    }
    // More orphans than a run releases: it stops at the last one it took.
    expect(await sweepOrphanObjects(main.db(), env.ARTIFACTS, NOW, 5)).toEqual({ processed: 5 });
    expect(await cursor()).toBe(`u_m${sha(4)}`);
    // One appears behind the cursor: the next run still finds it, with those left.
    await addObject(main, { ownerId: "u_a", sha256: sha(1) });
    expect(await sweepOrphanObjects(main.db(), env.ARTIFACTS, NOW, 5)).toEqual({ processed: 4 });
    expect(await objects()).toEqual([]);
    expect((await env.ARTIFACTS.list()).objects).toEqual([]);
    expect(await cursor()).toBe("");
  });
});

describe("a pass over several runs", () => {
  const CAPS = { pageSize: 2, maxPages: 1 };
  const sweep = (db = main.db(), bucket: R2Bucket = env.ARTIFACTS) =>
    sweepOrphanObjects(db, bucket, NOW, 50, CAPS);

  async function six() {
    for (let i = 1; i <= 6; i += 1) {
      await addObject(main, { ownerId: "u_m", sha256: sha(i) });
      if (i !== 5) await reference(main, "u_m", sha(i));
    }
  }

  it("goes on when the cursor's object is gone, or the cursor is no position at all", async () => {
    await six();
    await sweep();
    expect(await cursor()).toBe(`u_m${sha(2)}`);
    await env.DB.prepare("delete from version_files where sha256 = ?").bind(sha(2)).run();
    await releaseOrphans(main.db(), env.ARTIFACTS, [{ ownerId: "u_m", sha256: sha(2) }], NOW);
    expect(await sweep()).toEqual({ processed: 0 });
    expect(await sweep()).toEqual({ processed: 1 });
    expect((await objects()).map((o) => o.sha256)).toEqual([1, 3, 4, 6].map(sha));

    for (const odd of ["", "x", "zzzz", "~".repeat(200), `u_m${sha(3)}`]) {
      await addObject(main, { ownerId: "u_m", sha256: sha(5) });
      await setCursor(odd);
      let processed = 0;
      for (let run = 0; run < 5; run += 1) processed += (await sweep()).processed;
      expect(processed, odd).toBe(1);
    }
  });

  it("repeats a run that died before it saved its cursor", async () => {
    await six();
    await setCursor(`u_m${sha(4)}`);
    const noDelete = new Proxy(env.ARTIFACTS, {
      get(target, property) {
        if (property === "delete") return () => Promise.reject(new Error("R2 is down"));
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await expect(sweep(main.db(), noDelete)).rejects.toThrow("R2 is down");
    // The release committed with its job, which deletes the bytes; the cursor did not move.
    expect(await cursor()).toBe(`u_m${sha(4)}`);
    expect((await contents(main)).jobs).toHaveLength(1);

    await addObject(main, { ownerId: "u_m", sha256: sha(5) });
    const noSave = new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => {
            if (/insert into "maintenance_cursors"/.test(query)) throw new Error("D1 is down");
            return target.prepare(query);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const failing = regionsFromEnv({ ...env, DB: aliasBinding(noSave, env.DB) }).get("default").db;
    await expect(sweep(failing)).rejects.toThrow();
    expect(await cursor()).toBe(`u_m${sha(4)}`);
    // The release had committed; this run reads what is left and reaches the end.
    expect(await sweep()).toEqual({ processed: 0 });
    expect(await cursor()).toBe("");
  });

  it("keeps an object referenced again between its page and its release", async () => {
    await six();
    await setCursor(`u_m${sha(4)}`);
    await sweep(racing(() => reference(main, "u_m", sha(5))));
    expect((await objects()).map((o) => o.sha256)).toEqual([1, 2, 3, 4, 5, 6].map(sha));
    expect((await env.ARTIFACTS.list()).objects).toHaveLength(6);
  });
});

describe("a page or a cursor that is wrong", () => {
  /** A handle whose sweep pages call every object an orphan, whatever references it. */
  function lying() {
    let pages = 0;
    const binding = new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => {
            const wrong = query.replace(
              /^(select "owner_id", "sha256", )not exists \(.*?\) from/,
              '$11 as "lie" from',
            );
            if (wrong !== query) pages += 1;
            return target.prepare(wrong);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const db = regionsFromEnv({ ...env, DB: aliasBinding(binding, env.DB) }).get("default").db;
    return { db, pages: () => pages };
  }

  async function mixed() {
    for (let i = 1; i <= 7; i += 1) {
      const state = i % 2 === 0 ? ("pending" as const) : ("verified" as const);
      await addObject(main, { ownerId: "u_m", sha256: sha(i), state });
      if (i !== 5) await reference(main, "u_m", sha(i));
    }
  }

  it("releases only the real orphan when every object is called one", async () => {
    await mixed();
    const { db, pages } = lying();
    const every = await orphanPage(db, sql`${""}`, null, 100);
    expect(every.map((row) => row.orphan)).toEqual([1, 1, 1, 1, 1, 1, 1]);
    // The page proposes all seven; `releaseOrphans` decides again and takes the fifth.
    expect(await sweepOrphanObjects(db, env.ARTIFACTS, NOW)).toEqual({ processed: 7 });
    expect(pages()).toBe(2);
    const left = [1, 2, 3, 4, 6, 7].map(sha);
    expect((await objects()).map((o) => o.sha256)).toEqual(left);
    const after = await contents(main);
    expect(after.keys).toEqual(left.map((hash) => `objects/u_m/${hash}`));
    expect(after.usage).toEqual([{ owner_id: "u_m", stored_bytes: 30 }]);
    // A second run has nothing to take, however wrong its page is.
    await sweepOrphanObjects(db, env.ARTIFACTS, NOW);
    expect(await contents(main)).toEqual(after);
  });

  it.each([
    "x",
    "~".repeat(300),
    "\u0000",
    `u_m${"z".repeat(64)}`,
    "' or 1=1 --",
    "\ud83d\ude00".repeat(40),
  ])("deletes nothing in use from a corrupt cursor (%j)", async (odd) => {
    await mixed();
    await setCursor(odd);
    const caps = { pageSize: 2, maxPages: 2 };
    for (let run = 0; run < 6; run += 1) {
      await sweepOrphanObjects(lying().db, env.ARTIFACTS, NOW, 50, caps);
    }
    expect((await objects()).map((o) => o.sha256)).toEqual([1, 2, 3, 4, 6, 7].map(sha));
    expect((await env.ARTIFACTS.list()).objects).toHaveLength(6);
  });
});

describe("against the whole-table sweep, on random histories", () => {
  const OWNERS = ["u_a", "u_b", "ws_c", "u_a1"];
  const CAPS = { pageSize: 4, maxPages: 3 };
  const LIMIT = 5;

  /** One random change, applied to every store: what publishes, prunes and transfers leave. */
  async function change(rand: () => number, targets: Store[]) {
    const rows = await objects(targets[0]);
    const row = rows[Math.floor(rand() * rows.length)];
    const owner = OWNERS[Math.floor(rand() * OWNERS.length)] as string;
    const roll = rand();
    const fresh = sha(Math.floor(rand() * 2 ** 48));
    const size = 1 + Math.floor(rand() * 100);
    const state = rand() < 0.3 ? ("pending" as const) : ("verified" as const);
    const referenced = rand() < 0.7;
    const apply = async (store: Store) => {
      if (!row || roll < 0.5) {
        await addObject(store, { ownerId: owner, sha256: fresh, size, state });
        if (referenced) await reference(store, owner, fresh);
      } else if (roll < 0.7) {
        await store.d1
          .prepare("delete from version_files where owner_id = ? and sha256 = ?")
          .bind(row.ownerId, row.sha256)
          .run();
      } else if (roll < 0.8) {
        await reference(store, row.ownerId, row.sha256);
      } else if (!rows.some((o) => o.ownerId === owner && o.sha256 === row.sha256)) {
        // A transfer: the target's row shares the R2 key and the manifest entry moves.
        await addObject(store, { ownerId: owner, sha256: row.sha256, size, state }, row.r2Key);
        await store.d1
          .prepare("delete from version_files where owner_id = ? and sha256 = ?")
          .bind(row.ownerId, row.sha256)
          .run();
        await reference(store, owner, row.sha256);
      }
    };
    await Promise.all(targets.map(apply));
  }

  it.each([1, 2, 3, 4, 5, 6])("releases the same over one pass (history %i)", async (seed) => {
    const rand = random(seed);
    for (let i = 0; i < 45; i += 1) await change(rand, [stores.default, stores.eu]);
    expect(await contents(stores.eu)).toEqual(await contents(stores.default));
    const orphans = (await oldOrphans(main.db(), 1_000)).map(keyOf).sort();
    expect(orphans.length).toBeGreaterThan(LIMIT);
    // Somewhere in the table, as after any earlier run: the pass goes around from there.
    const start = await objects();
    await setCursor(keyOf(start[Math.floor(rand() * start.length)] as (typeof start)[number]));

    const released: string[] = [];
    // A run reads at least two full pages or releases its limit.
    const runs = Math.ceil(start.length / 8) + Math.ceil(orphans.length / LIMIT) + 1;
    for (let run = 0; run < runs; run += 1) {
      const before = (await objects()).map(keyOf);
      await sweepOrphanObjects(main.db(), main.bucket, NOW, LIMIT, CAPS);
      const after = new Set((await objects()).map(keyOf));
      released.push(...before.filter((key) => !after.has(key)));
    }
    expect(released.sort()).toEqual(orphans);

    // The old sweep, on the region with its own database.
    const eu = stores.eu.db();
    for (let left = await oldOrphans(eu, 50); left.length > 0; left = await oldOrphans(eu, 50)) {
      await releaseOrphans(eu, stores.eu.bucket, left, NOW);
    }
    expect(await contents(stores.default)).toEqual(await contents(stores.eu));
  });

  it.each([
    { seed: 11, name: "default" as const },
    { seed: 12, name: "default" as const },
    { seed: 13, name: "eu" as const },
    { seed: 14, name: "eu" as const },
  ])("finds every orphan within a pass while rows change ($name, $seed)", async (test) => {
    const store = stores[test.name];
    const rand = random(test.seed);
    for (let i = 0; i < 30; i += 1) await change(rand, [store]);
    /** Orphans not released yet, and the runs each has waited. */
    let waiting = new Map<string, number>();
    let most = 0;
    let created = 0;
    for (let run = 0; run < 40; run += 1) {
      for (let i = 0; i < 3; i += 1) await change(rand, [store]);
      const before = await objects(store);
      most = Math.max(most, before.length);
      const orphans = (await oldOrphans(store.db(), 1_000)).map(keyOf);
      created += orphans.filter((key) => !waiting.has(key)).length;
      await sweepOrphanObjects(store.db(), store.bucket, NOW, LIMIT, CAPS);
      const after = new Set((await objects(store)).map(keyOf));
      const gone = before.map(keyOf).filter((key) => !after.has(key));
      // Never anything the whole-table sweep would have kept at that moment.
      expect(orphans).toEqual(expect.arrayContaining(gone));
      waiting = new Map(
        orphans.filter((key) => after.has(key)).map((key) => [key, (waiting.get(key) ?? 0) + 1]),
      );
      const pass = Math.ceil(most / 8) + Math.ceil(most / LIMIT) + 1;
      expect(Math.max(0, ...waiting.values())).toBeLessThanOrEqual(pass);
    }
    expect(created).toBeGreaterThan(20);
    // Left alone, one more pass leaves none, and the storage counted is what is stored.
    for (let run = 0; run < Math.ceil(most / 8) + Math.ceil(most / LIMIT) + 1; run += 1) {
      await sweepOrphanObjects(store.db(), store.bucket, NOW, LIMIT, CAPS);
    }
    expect(await oldOrphans(store.db(), 1)).toEqual([]);
    const drift = await store.d1
      .prepare(
        "select owner_id from account_usage u where stored_bytes <> (select coalesce(sum(size), 0) from objects o where o.owner_id = u.owner_id and o.state = 'verified')",
      )
      .all();
    expect(drift.results).toEqual([]);
    const { objects: rows, keys } = await contents(store);
    expect(keys).toEqual([...new Set(rows.map((row) => row.r2Key))].sort());
  });
});
