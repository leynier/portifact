// The re-render scan walks the artifacts in pages from a cursor (packages/services/src/maintenance.ts).
// A renderer security fix depends on it, so it is held to the whole-table selection it replaced,
// kept here as the oracle: a pass takes exactly the versions that selection finds, once each,
// while an idle run reads a bounded number of rows whatever the size of the tables.
import { env } from "cloudflare:test";
import { aliasBinding, regionsFromEnv } from "@portifact/db";
import { RENDERER_VERSION, SECURE_RENDERER_VERSION } from "@portifact/render";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  documentPage,
  outdatedDocuments,
  RERENDER_CAPS,
  rerenderDocuments,
} from "../src/maintenance.ts";
import { NOW } from "./fixtures.ts";

const OWNER = "u_owner";
const db = () => regionsFromEnv(env).get("default").db;

/** The due versions exactly as the whole-table scan chose them. */
const OLD_SELECTION = `select v.id as id from versions v
  join artifacts a on a.id = v.artifact_id
  join version_files f on f.version_id = v.id and f.kind = 'published' and f.path = v.entrypoint
  join objects o on o.owner_id = f.owner_id and o.sha256 = f.sha256
  where a.type in ('markdown', 'text') and a.state in ('active', 'archived', 'suspended')
    and v.state = 'committed' and (v.renderer_version is null or cast(v.renderer_version as integer) < 1)
  order by a.id, v.id`;

async function oldSelection() {
  const { results } = await env.DB.prepare(OLD_SELECTION).all<{ id: string }>();
  return results.map((row) => row.id);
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

const artifactId = (n: number) => `art${String(n).padStart(7, "0")}`;
const sha = (n: number) => n.toString(16).padStart(64, "0");
let hashes = 0;

interface Version {
  renderer?: string | null;
  state?: string;
  /** `lost` has no bytes in R2, `unlisted` no manifest entry. */
  source?: "stored" | "lost" | "unlisted";
}

async function add(id: string, versions: Version[], type = "text", state = "active") {
  const statements = [
    env.DB.prepare(
      "insert into artifacts (id, owner_id, type, name, state, created_at, updated_at) values (?, ?, ?, 'Plan', ?, 1, 1)",
    ).bind(id, OWNER, type, state),
  ];
  for (const [i, version] of versions.entries()) {
    const { renderer = "0", state: versionState = "committed", source = "stored" } = version;
    const versionId = `${id}_v${i}`;
    const hash = sha(++hashes);
    statements.push(
      env.DB.prepare(
        "insert into versions (id, artifact_id, number, author_id, state, entrypoint, published_bytes, renderer_version, created_at) values (?, ?, ?, 'u', ?, 'notes.txt', 1, ?, 1)",
      ).bind(versionId, id, i + 1, versionState, renderer),
    );
    if (source === "unlisted") continue;
    if (source === "stored") await env.ARTIFACTS.put(`objects/${OWNER}/${hash}`, `text ${hash}`);
    statements.push(
      env.DB.prepare(
        "insert into objects (owner_id, sha256, size, r2_key, state, created_at) values (?, ?, 1, ?, 'verified', 1)",
      ).bind(OWNER, hash, `objects/${OWNER}/${hash}`),
      env.DB.prepare(
        "insert into version_files (version_id, kind, path, owner_id, sha256, size, content_type) values (?, 'published', 'notes.txt', ?, ?, 1, 'text/plain')",
      ).bind(versionId, OWNER, hash),
    );
  }
  await env.DB.batch(statements);
}

/** `count` artifacts, one in five a document, each with two versions rendered as today. */
async function seedCurrent(from: number, count: number) {
  const rows = `with recursive s(i) as (select ${from} union all select i + 1 from s where i + 1 < ${from + count})`;
  const id = "printf('art%07d', i)";
  const version = (n: number) =>
    env.DB.prepare(
      `insert into versions (id, artifact_id, number, author_id, state, entrypoint, published_bytes, renderer_version, created_at) ${rows} select ${id} || '_v${n}', ${id}, ${n}, 'u', 'committed', 'index.html', 1, case when i % 5 = 0 then '${RENDERER_VERSION}' end, 1 from s`,
    );
  await env.DB.batch([
    env.DB.prepare(
      `insert into artifacts (id, owner_id, type, name, state, created_at, updated_at) ${rows} select ${id}, '${OWNER}', case when i % 5 = 0 then 'markdown' else 'site' end, 'Plan', 'active', 1, 1 from s`,
    ),
    version(1),
    version(2),
    env.DB.prepare(
      `insert or ignore into objects (owner_id, sha256, size, r2_key, state, created_at) values ('${OWNER}', '${sha(1)}', 1, 'gone', 'verified', 1)`,
    ),
    env.DB.prepare(
      `insert into version_files (version_id, kind, path, owner_id, sha256, size, content_type) select id, 'published', 'index.html', '${OWNER}', '${sha(1)}', 1, 't' from versions where artifact_id >= ?`,
    ).bind(artifactId(from)),
  ]);
}

/** A handle that adds up the calls it makes and the rows D1 read for them. */
function metered() {
  const total = { calls: 0, read: 0 };
  const real = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args));
        if (property === "raw") {
          // `raw` has no metadata and `all` merges columns of one name: the read runs twice.
          return async () => {
            total.calls += 1;
            total.read += (await target.all()).meta.rows_read;
            return target.raw();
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
  const handle = regionsFromEnv({ ...env, DB: aliasBinding(binding, env.DB) }).get("default").db;
  return { handle, total };
}

async function cursor() {
  const row = await env.DB.prepare(
    "select cursor from maintenance_cursors where name = 'rerender_documents'",
  ).first<{ cursor: string }>();
  return row?.cursor ?? "";
}

async function setCursor(value: string) {
  await env.DB.prepare(
    "insert or replace into maintenance_cursors (name, cursor, pass_started_at, updated_at) values ('rerender_documents', ?, 0, 0)",
  )
    .bind(value)
    .run();
}

/** What the scan recorded: `<secure version>:<passes ended>`. */
async function progress() {
  const row = await env.DB.prepare(
    "select cursor from maintenance_cursors where name = 'rerender_passes'",
  ).first<{ cursor: string }>();
  return row?.cursor ?? "";
}

async function setProgress(value: string) {
  await env.DB.prepare(
    "insert or replace into maintenance_cursors (name, cursor, pass_started_at, updated_at) values ('rerender_passes', ?, 0, 0)",
  )
    .bind(value)
    .run();
}
/** The scan caught up with the current secure version: it reads its idle pages. */
const CAUGHT_UP = `${SECURE_RENDERER_VERSION}:2`;

/** Walks one pass of the selection, without rendering, and returns the versions it took. */
async function pass(limit: number, caps: { pageSize: number; maxPages: number }) {
  const all = { ...caps, catchUpPages: caps.maxPages };
  const taken: string[] = [];
  for (let run = 0; run < 500; run += 1) {
    const { due, resume } = await outdatedDocuments(db(), limit, all);
    expect(due.length).toBeLessThanOrEqual(limit);
    taken.push(...due.map((version) => version.versionId));
    await setCursor(resume ?? "");
    if (resume === null) return taken;
  }
  throw new Error("the pass never ended");
}

beforeEach(async () => {
  await env.DB.batch(
    [
      "version_files",
      "versions",
      "artifacts",
      "objects",
      "account_usage",
      "outbox",
      "maintenance_cursors",
    ].map((table) => env.DB.prepare(`delete from ${table}`)),
  );
  await env.DB.prepare(
    "insert into account_usage (owner_id, month_started_at, updated_at) values (?, 0, 0)",
  )
    .bind(OWNER)
    .run();
  await setProgress(CAUGHT_UP);
});

describe("what an idle re-render scan reads", () => {
  const perRun = RERENDER_CAPS.pageSize * RERENDER_CAPS.maxPages;

  it("is what it was on a small table and stops growing on a large one", async () => {
    // Every artifact once, and for each document its two versions and the end of their range.
    const rows = (artifacts: number) => artifacts + (artifacts / 5) * 3;
    let seeded = 0;
    for (const { count, calls } of [
      { count: 100, calls: 1 },
      { count: 1_500, calls: 1 },
      // Five pages and the cursor's save.
      { count: perRun + 2_000, calls: 6 },
      { count: perRun + 8_000, calls: 6 },
    ]) {
      await seedCurrent(seeded, count - seeded);
      seeded = count;
      await setCursor("");
      const { handle, total } = metered();
      expect(await rerenderDocuments(handle, env.ARTIFACTS, NOW)).toEqual({ processed: 0 });
      expect(total.read).toBeGreaterThanOrEqual(Math.min(count, perRun));
      expect(total.read).toBeLessThanOrEqual(rows(Math.min(count, perRun)) + 10);
      expect(total.calls).toBe(calls);
      // A table the run read whole leaves no cursor: the next run reads it whole again.
      expect(await cursor()).toBe(count > perRun ? artifactId(perRun - 1) : "");
    }
  });

  it("seeks the primary key from the cursor and never walks the versions", async () => {
    const query = documentPage(db(), sql`${artifactId(1)}`, 5).toSQL();
    const { results } = await env.DB.prepare(`explain query plan ${query.sql}`)
      .bind(...query.params)
      .all<{ detail: string }>();
    const plan = results.map((row) => row.detail).join("\n");
    expect(plan).toMatch(/SEARCH artifacts USING INDEX sqlite_autoindex_artifacts_1 \(id>/);
    expect(plan).toMatch(/SEARCH versions USING INDEX versions_artifact_state_idx/);
    expect(plan).not.toMatch(/SCAN|TEMP B-TREE/);
  });
});

describe("a pass", () => {
  it.each([1, 2, 3, 4])(
    "takes what the whole-table scan found, once each (history %i)",
    async (seed) => {
      const next = random(seed);
      const pick = <T>(values: readonly T[]) => values[Math.floor(next() * values.length)] as T;
      for (let i = 0; i < 90; i += 1) {
        const versions = Array.from({ length: Math.floor(next() * 5) }, () => ({
          renderer: pick([null, "0", "x", "", "1", RENDERER_VERSION]),
          state: pick(["committed", "committed", "committed", "uploading", "ready", "expired"]),
          source: pick(["lost", "lost", "unlisted"] as const),
        }));
        const state = pick(["active", "active", "archived", "suspended", "purging", "draft"]);
        await add(artifactId(i), versions, pick(["markdown", "text", "site"]), state);
      }
      const expected = await oldSelection();
      expect(expected.length).toBeGreaterThan(5);
      for (const [limit, pageSize, maxPages] of [
        [1, 1, 1],
        [2, 3, 2],
        [3, 7, 1],
        [10, 5, 3],
        [500, 100, 5],
      ] as const) {
        expect(await pass(limit, { pageSize, maxPages })).toEqual(expected);
      }
    },
  );

  it("re-renders every outdated document, more than a run takes, past those whose source is lost", async () => {
    await add(artifactId(1), [{ source: "lost" }, { source: "lost" }, { source: "lost" }, {}, {}]);
    await add(artifactId(2), [{ renderer: RENDERER_VERSION }]);
    await add(artifactId(3), [{}, { renderer: null }], "markdown", "archived");
    await add(artifactId(4), [{}], "text", "suspended");
    const processed: number[] = [];
    for (let run = 0; run < 4; run += 1) {
      processed.push((await rerenderDocuments(db(), env.ARTIFACTS, NOW, 2)).processed);
    }
    // Two lost, one lost and one done, one of each of two artifacts, and the rest.
    expect(processed).toEqual([0, 1, 2, 2]);
    expect(await oldSelection()).toEqual([0, 1, 2].map((n) => `${artifactId(1)}_v${n}`));
  });

  it("starts again at the end, so what turns up behind the cursor waits one pass at most", async () => {
    for (const n of [2, 3, 4]) await add(artifactId(n), [{ renderer: RENDERER_VERSION }]);
    const caps = { pageSize: 2, maxPages: 1, catchUpPages: 1 };
    const run = () => rerenderDocuments(db(), env.ARTIFACTS, NOW, 10, caps);
    await run();
    expect(await cursor()).toBe(artifactId(3));
    await add(artifactId(1), [{}]);
    // The artifact the cursor names may be gone.
    await env.DB.prepare("delete from artifacts where id = ?").bind(artifactId(3)).run();
    expect(await run()).toEqual({ processed: 0 });
    expect(await cursor()).toBe("");
    expect(await run()).toEqual({ processed: 1 });
    expect(await oldSelection()).toEqual([]);
  });

  it("is repeated from the same place by the run after one that died", async () => {
    await add(artifactId(1), [{}]);
    await add(artifactId(2), [{}]);
    await setCursor(artifactId(1));
    const broken = new Proxy(env.ARTIFACTS, {
      get(target, property) {
        if (property === "get") return () => Promise.reject(new Error("R2 is down"));
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await expect(rerenderDocuments(db(), broken, NOW)).rejects.toThrow("R2 is down");
    expect(await cursor()).toBe(artifactId(1));
    expect(await rerenderDocuments(db(), env.ARTIFACTS, NOW)).toEqual({ processed: 1 });
    expect(await oldSelection()).toEqual([`${artifactId(1)}_v0`]);
  });

  it("reads a bounded number of rows right after a security fix makes every document due", async () => {
    await seedCurrent(0, 3_000);
    await env.DB.prepare(
      "update versions set renderer_version = '0' where renderer_version is not null",
    ).run();
    await setProgress("0:2");
    const { handle, total } = metered();
    const { due, resume } = await outdatedDocuments(handle, 10);
    expect(due.map((version) => version.versionId)).toEqual((await oldSelection()).slice(0, 10));
    expect(resume).toBe(`${artifactId(20)}${artifactId(20)}_v2`);
    // One page, and the ten versions with what they join: never every document of the page.
    expect(total.read).toBeLessThanOrEqual(2 * RERENDER_CAPS.pageSize);
  });
});

describe("after the secure renderer version changes", () => {
  // An idle run reads 2 artifacts and one that catches up 10.
  const CAPS = { pageSize: 2, maxPages: 1, catchUpPages: 5 };
  const COUNT = 39;
  const run = () => rerenderDocuments(db(), env.ARTIFACTS, NOW, 10, CAPS);
  const current = { renderer: RENDERER_VERSION, source: "lost" as const };
  const outdate = (n: number) =>
    env.DB.prepare("update versions set renderer_version = null where artifact_id = ?")
      .bind(artifactId(n))
      .run();

  /** `COUNT` documents rendered as today, but outdated the ones in `outdated`. */
  async function documents(outdated: number[]) {
    for (let n = 0; n < COUNT; n += 1) {
      await add(artifactId(n), [outdated.includes(n) ? {} : current]);
    }
  }

  it("finds a lone outdated document within one fast pass, wherever the idle walk was", async () => {
    await documents([3, 38]);
    await setProgress("0:2");
    await setCursor(artifactId(20));
    expect(await run()).toEqual({ processed: 1 });
    // It started at the beginning, not where the idle walk was.
    expect(await cursor()).toBe(artifactId(9));
    expect(await progress()).toBe(`${SECURE_RENDERER_VERSION}:0`);
    for (const processed of [0, 0, 1]) expect(await run()).toEqual({ processed });
    expect(await progress()).toBe(`${SECURE_RENDERER_VERSION}:1`);
    expect(await oldSelection()).toEqual([]);
  });

  it("finds in the second fast pass what turned up behind the first, then idles again", async () => {
    await documents([]);
    await setProgress("");
    for (let i = 0; i < 3; i += 1) await run();
    // An app Worker not deployed yet commits an old rendering, or a rollback copies one.
    await add(artifactId(COUNT).replace("art", "ara"), [{}]);
    expect(await run()).toEqual({ processed: 0 });
    expect(await progress()).toBe(`${SECURE_RENDERER_VERSION}:1`);
    expect(await run()).toEqual({ processed: 1 });
    for (let i = 0; i < 3; i += 1) await run();
    expect(await progress()).toBe(`${SECURE_RENDERER_VERSION}:1`);
    await run();
    expect(await progress()).toBe(CAUGHT_UP);
    await run();
    expect(await cursor()).toBe(artifactId(0));
    expect(await progress()).toBe(CAUGHT_UP);
  });

  it("does not count a pass whose run died", async () => {
    await documents([38]);
    await setProgress(`${SECURE_RENDERER_VERSION}:1`);
    await setCursor(artifactId(35));
    const broken = new Proxy(env.ARTIFACTS, {
      get(target, property) {
        if (property === "get") return () => Promise.reject(new Error("R2 is down"));
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await expect(rerenderDocuments(db(), broken, NOW, 10, CAPS)).rejects.toThrow("R2 is down");
    expect(await progress()).toBe(`${SECURE_RENDERER_VERSION}:1`);
    expect(await run()).toEqual({ processed: 1 });
    expect(await progress()).toBe(CAUGHT_UP);
  });

  it.each([1, 2, 3])(
    "never misses a document, whatever changes between runs (history %i)",
    async (seed) => {
      const next = random(seed);
      await documents([]);
      // The most runs an idle pass takes, twice: what is behind the cursor waits for the next one.
      const longest = 2 * Math.ceil((COUNT + 1) / 2);
      const waiting = new Map<string, number>();
      let longestSeen = 0;
      for (let step = 0; step < 150; step += 1) {
        if (step < 100) {
          if (next() < 0.3) await outdate(Math.floor(next() * COUNT));
          // A release, the return to the one before it, a restored or a damaged record.
          if (step % 30 === 29)
            await setProgress(["0:2", "", "x", "1:1"][Math.floor(next() * 4)] as string);
        }
        const { due, resume, nextProgress } = await outdatedDocuments(db(), 10, CAPS);
        // Rendered, as the scan records it.
        for (const { versionId } of due) {
          await env.DB.prepare("update versions set renderer_version = ? where id = ?")
            .bind(RENDERER_VERSION, versionId)
            .run();
        }
        await setCursor(resume ?? "");
        await setProgress(nextProgress);
        const left = new Set(await oldSelection());
        for (const id of waiting.keys()) if (!left.has(id)) waiting.delete(id);
        for (const id of left) {
          waiting.set(id, (waiting.get(id) ?? 0) + 1);
          longestSeen = Math.max(longestSeen, waiting.get(id) as number);
        }
      }
      expect(longestSeen).toBeGreaterThan(0);
      expect(longestSeen).toBeLessThanOrEqual(longest);
      expect(await oldSelection()).toEqual([]);
    },
    60_000,
  );
});
