// Releasing objects works on lists of up to 500 at a time (packages/services/src/maintenance.ts).
// It deletes people's bytes, so it is held to the release it replaced, 40 at a time, kept here as
// the oracle; the trips are counted, and every job it writes is one the consumer can read.
import { env } from "cloudflare:test";
import { DELETE_OBJECTS_KEYS_MAX, DeleteObjectsPayload } from "@portifact/contracts";
import { aliasBinding, type RegionalDb, regionsFromEnv, schema } from "@portifact/db";
import { eq, inArray, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { releaseOrphans } from "../src/maintenance.ts";
import { runJob } from "../src/outbox.ts";
import { NOW } from "./fixtures.ts";

const regions = () => regionsFromEnv(env);
const stores = {
  default: { d1: env.DB, bucket: env.ARTIFACTS, db: () => regions().get("default").db },
  eu: { d1: env.DB_EU, bucket: env.ARTIFACTS_EU, db: () => regions().get("eu").db },
};
type Store = (typeof stores)["default"];
const main = stores.default;
const sha = (n: number) => n.toString(16).padStart(64, "0");

interface Row {
  owner: string;
  n: number;
  size: number;
  state: "pending" | "verified";
  referenced: boolean;
  /** Whose key the bytes are under: another owner's after a transfer. */
  keyOwner: string;
}
const keyOf = (row: Row) => `objects/${row.keyOwner}/${sha(row.n)}`;
const plain = (n: number, more: Partial<Row> = {}): Row => ({
  owner: "u_a",
  n,
  size: 1 + (n % 7),
  state: "verified",
  referenced: false,
  keyOwner: "u_a",
  ...more,
});

async function seed(store: Store, rows: Row[], bytes = true) {
  const json = JSON.stringify(
    rows.map((r) => [r.owner, sha(r.n), r.size, keyOf(r), r.state, r.referenced ? 1 : 0]),
  );
  const at = (i: number) => `json_extract(value, '$[${i}]')`;
  await store.d1.batch([
    store.d1
      .prepare(
        `insert into objects (owner_id, sha256, size, r2_key, state, created_at) select ${at(0)}, ${at(1)}, ${at(2)}, ${at(3)}, ${at(4)}, 1 from json_each(?)`,
      )
      .bind(json),
    store.d1
      .prepare(
        `insert into version_files (version_id, kind, path, owner_id, sha256, size, content_type) select 'ver_base', 'published', ${at(0)} || ${at(1)}, ${at(0)}, ${at(1)}, ${at(2)}, 'text/html' from json_each(?) where ${at(5)} = 1`,
      )
      .bind(json),
    store.d1
      .prepare(
        `insert into account_usage (owner_id, stored_bytes, month_started_at, updated_at) select ${at(0)}, sum(case when ${at(4)} = 'verified' then ${at(2)} else 0 end), 0, 0 from json_each(?) group by 1`,
      )
      .bind(json),
  ]);
  if (bytes) {
    await Promise.all([...new Set(rows.map(keyOf))].map((key) => store.bucket.put(key, "x")));
  }
}

const candidates = (rows: Row[]) => rows.map((r) => ({ ownerId: r.owner, sha256: sha(r.n) }));

async function contents(store: Store) {
  const all = async (query: string) => (await store.d1.prepare(query).all()).results;
  const keys: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await store.bucket.list(cursor ? { cursor } : {});
    keys.push(...page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return {
    objects: await all("select owner_id, sha256, r2_key, state from objects order by 1, 2"),
    usage: await all("select owner_id, stored_bytes from account_usage order by 1"),
    outbox: await all("select topic, payload from outbox"),
    keys: keys.sort(),
  };
}

/** The release as it was: 40 objects a round, their hashes bound one by one. */
async function oldRelease(
  db: RegionalDb,
  bucket: R2Bucket,
  list: { ownerId: string; sha256: string }[],
) {
  const [o, vf] = [schema.objects, schema.versionFiles];
  const byOwner = Map.groupBy(list, (row) => row.ownerId);
  for (const [ownerId, rows] of byOwner) {
    const hashes = [...new Set(rows.map((row) => row.sha256))];
    for (let i = 0; i < hashes.length; i += 40) {
      const chunk = hashes.slice(i, i + 40);
      const orphan = sql`${o.ownerId} = ${ownerId} and ${o.sha256} in (${sql.join(
        chunk.map((hash) => sql`${hash}`),
        sql`, `,
      )}) and not exists (select 1 from ${vf} where ${vf.ownerId} = ${o.ownerId} and ${vf.sha256} = ${o.sha256})`;
      const [, removed] = await db.batch([
        db
          .update(schema.accountUsage)
          .set({
            storedBytes: sql`max(0, ${schema.accountUsage.storedBytes} - (select coalesce(sum(${o.size}), 0) from ${o} where ${orphan} and ${o.state} = 'verified'))`,
          })
          .where(eq(schema.accountUsage.ownerId, ownerId)),
        db.delete(o).where(orphan).returning({ r2Key: o.r2Key }),
      ]);
      if (removed.length === 0) continue;
      const keys = removed.map((row) => row.r2Key);
      const kept = await db.select({ key: o.r2Key }).from(o).where(inArray(o.r2Key, keys));
      const gone = keys.filter((key) => !kept.some((row) => row.key === key));
      if (gone.length > 0) await bucket.delete(gone);
    }
  }
}

beforeEach(async () => {
  for (const store of Object.values(stores)) {
    const { keys } = await contents(store);
    if (keys.length > 0) await store.bucket.delete(keys.slice(0, 1_000));
    await store.d1.batch(
      ["version_files", "versions", "artifacts", "objects", "account_usage", "outbox"].map(
        (table) => store.d1.prepare(`delete from ${table}`),
      ),
    );
    await store.d1.batch([
      store.d1.prepare(
        "insert into artifacts (id, owner_id, type, name, state, created_at, updated_at) values ('listssites', 'u_base', 'site', 'Plan', 'draft', 1, 1)",
      ),
      store.d1.prepare(
        "insert into versions (id, artifact_id, number, author_id, entrypoint, published_bytes, created_at) values ('ver_base', 'listssites', 1, 'u_base', 'index.html', 1, 1)",
      ),
    ]);
  }
});

/** The default store with its trips counted, and `during` run in place of each R2 delete. */
function counted(during?: () => Promise<void>) {
  const trips = { d1: 0, r2: 0 };
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args));
        if (property === "real") return target;
        const value = Reflect.get(target, property, target);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          trips.d1 += 1;
          return value.apply(target, args);
        };
      },
    });
  const binding = new Proxy(env.DB, {
    get(target, property) {
      if (property === "prepare") return (query: string) => wrap(target.prepare(query));
      if (property === "batch") {
        return (statements: (D1PreparedStatement & { real?: D1PreparedStatement })[]) => {
          trips.d1 += 1;
          return target.batch(statements.map((statement) => statement.real ?? statement));
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const bucket = new Proxy(env.ARTIFACTS, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        trips.r2 += 1;
        if (property === "delete" && during) return during();
        return value.apply(target, args);
      };
    },
  });
  const db = regionsFromEnv({ ...env, DB: aliasBinding(binding, env.DB) }).get("default").db;
  return { db, bucket, trips };
}

describe("releasing a list of objects", () => {
  it.each([
    { count: 1, d1: 3, r2: 1 },
    { count: 40, d1: 3, r2: 1 },
    { count: 500, d1: 3, r2: 1 },
    { count: 1_000, d1: 6, r2: 2 },
  ])("takes $d1 database and $r2 storage trips for $count", async ({ count, d1, r2 }) => {
    const rows = Array.from({ length: count }, (_, n) => plain(n));
    await seed(main, rows, false);
    const { db, bucket, trips } = counted();
    await releaseOrphans(db, bucket, candidates(rows), NOW);
    expect(trips).toEqual({ d1, r2 });
    expect(await contents(main)).toMatchObject({
      objects: [],
      outbox: [],
      usage: [{ stored_bytes: 0 }],
    });
  });

  it("owes the storage delete in jobs the consumer can read when the Worker dies", async () => {
    const rows = Array.from({ length: 250 }, (_, n) => plain(n, { referenced: n < 10 }));
    await seed(main, rows);
    const { db, bucket } = counted(() => Promise.reject(new Error("the Worker died")));
    await expect(releaseOrphans(db, bucket, candidates(rows), NOW)).rejects.toThrow("died");
    expect((await contents(main)).keys).toHaveLength(250);

    const jobs = await main.db().select().from(schema.outbox);
    const lists = jobs.map((job) => DeleteObjectsPayload.parse(job.payload).keys);
    expect(lists.map((keys) => keys.length)).toEqual([DELETE_OBJECTS_KEYS_MAX, 100, 40]);
    expect(lists.flat().sort()).toEqual(rows.slice(10).map(keyOf).sort());
    for (const { id } of jobs) {
      const message = { id, topic: "delete_objects" as const };
      expect(await runJob(main.db(), env.ARTIFACTS, message, NOW)).toBe("done");
    }
    expect((await contents(main)).keys).toEqual(rows.slice(0, 10).map(keyOf).sort());
  });

  it("seeks every object and key by its index", async () => {
    const plans: string[] = [];
    const binding = new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => {
            plans.push(query);
            return target.prepare(query);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const db = regionsFromEnv({ ...env, DB: aliasBinding(binding, env.DB) }).get("default").db;
    const rows = [plain(1), plain(2)];
    await seed(main, rows);
    await releaseOrphans(db, env.ARTIFACTS, candidates(rows), NOW);
    const objects = plans.filter((query) => query.includes('"objects"'));
    expect(objects).toHaveLength(4);
    for (const query of objects) {
      const holes = Array.from({ length: (query.match(/\?/g) ?? []).length }, () => "[]");
      const { results } = await env.DB.prepare(`explain query plan ${query}`)
        .bind(...holes)
        .all<{ detail: string }>();
      const plan = results.map((row) => row.detail).join("\n");
      expect(plan).toMatch(/SEARCH objects USING/);
      expect(plan).not.toMatch(/SCAN (objects|version_files)/);
    }
  });
});

describe("against the release it replaced, on random data", () => {
  function random(seedOf: number) {
    let state = seedOf >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), state | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it.each([1, 2, 3, 4])("leaves the same rows, bytes and counted storage (%i)", async (n) => {
    const rand = random(n);
    const rows: Row[] = [];
    for (let i = 0; i < 620; i += 1) {
      const owner = rand() < 0.85 ? "u_a" : "ws_b";
      const row = plain(i, {
        owner,
        keyOwner: rand() < 0.1 ? "u_z" : owner,
        size: 1 + Math.floor(rand() * 100),
        state: rand() < 0.3 ? "pending" : "verified",
        referenced: rand() < 0.4,
      });
      rows.push(row);
      // Another owner's row on the same key, as a transfer leaves it.
      if (rand() < 0.1) rows.push({ ...row, owner: "ws_c", referenced: rand() < 0.5 });
    }
    await Promise.all([seed(stores.default, rows), seed(stores.eu, rows)]);
    // Some of them, some twice, and some the owner never had.
    const picked = candidates(rows.filter(() => rand() < 0.9));
    picked.push(...picked.slice(0, 30), { ownerId: "u_a", sha256: sha(9_999) });
    await releaseOrphans(stores.default.db(), stores.default.bucket, picked, NOW);
    await oldRelease(stores.eu.db(), stores.eu.bucket, picked);
    const after = await contents(stores.default);
    expect(after).toEqual(await contents(stores.eu));
    expect(after.outbox).toEqual([]);
    expect(after.objects.length).toBeLessThan(rows.length);
  });
});
