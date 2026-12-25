// The prune's choice of versions whose upload was closed without a commit starts from the closed
// uploads: it reads a few rows for each of them, whatever the number of versions, and chooses
// exactly what the statement it replaced chose (kept here as the oracle).
import { env } from "cloudflare:test";
import { globalDb, regionalDb } from "@portifact/db";
import { beforeEach, describe, expect, it } from "vitest";
import { pruneVersions } from "../src/maintenance.ts";
import { NOW } from "./fixtures.ts";

const CHOICE = `"state" = 'uploading' and`;
const DATABASES = [
  ["one database", env.DB, "default"],
  ["a separate regional database", env.DB_EU, "eu"],
] as const;

/** A handle that records the statements that choose the abandoned uploads, with their reads. */
function metered(regional: D1Database) {
  const ran: { query: string; read: number }[] = [];
  const record = (database: D1Database) =>
    new Proxy(database, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => {
            const statement = target.prepare(query);
            if (!query.includes(CHOICE)) return statement;
            return {
              bind: (...values: unknown[]) => ({
                raw: async () => {
                  const result = await statement.bind(...values).all<Record<string, unknown>>();
                  ran.push({ query, read: result.meta.rows_read });
                  return result.results.map((row) => Object.values(row));
                },
              }),
            };
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  const global = record(env.DB);
  const database = regionalDb(regional === env.DB ? global : record(regional), globalDb(global));
  return { database, ran };
}

const series = (from: number, to: number) =>
  `with recursive s(i) as (select ${from} union all select i + 1 from s where i + 1 < ${to})`;
const versions = (from: number, to: number, state = "'committed'") =>
  `insert into versions (id, artifact_id, number, author_id, state, entrypoint, published_bytes, created_at) ${series(from, to)} select 'v' || i, 'uploadings', i + 1, 'u', ${state}, 'index.html', 1, 1 from s`;
const uploads = (from: number, to: number, state: string, version = "'v' || i") =>
  `insert into upload_sessions (id, owner_id, artifact_id, version_id, state, expires_at, created_at) ${series(from, to)} select 's' || i, 'u' || i, 'uploadings', ${version}, ${state}, i, 1 from s`;

const run = (d1: D1Database, queries: string[]) =>
  d1.batch(queries.map((query) => d1.prepare(query)));
const ids = async (d1: D1Database, query: string) =>
  (await d1.prepare(query).raw<[string]>()).map(([id]) => id);

/** What the statement chose before, which walked every version. */
const OLD_CHOICE =
  "select id from versions where state = 'uploading' and exists (select 1 from upload_sessions where upload_sessions.version_id = versions.id and upload_sessions.state in ('failed', 'aborted', 'expired')) order by id";

beforeEach(async () => {
  for (const [, d1] of DATABASES) {
    await run(d1, [
      "delete from upload_sessions",
      "delete from versions",
      "delete from artifacts",
      "delete from maintenance_cursors",
      "insert into artifacts (id, owner_id, type, name, state, created_at, updated_at) values ('uploadings', 'u', 'site', 'Plan', 'draft', 1, 1)",
    ]);
  }
});

describe.each(DATABASES)("abandoned uploads, with %s", (_, d1, region) => {
  /** The rows the choice reads in a run that finds nothing to delete. */
  async function idle() {
    const { database, ran } = metered(d1);
    expect(await pruneVersions(database, env.ARTIFACTS, NOW, 50, region)).toEqual({ processed: 0 });
    expect(ran).toHaveLength(1);
    return ran[0]?.read ?? Number.NaN;
  }

  it("are looked for in the same few rows whatever the number of versions", async () => {
    await run(d1, [
      versions(0, 300),
      uploads(0, 20, "'aborted'", "'gone' || i"),
      uploads(20, 40, "'committed'"),
    ]);
    const small = await idle();
    await run(d1, [versions(300, 3_000), uploads(40, 1_000, "'committed'")]);
    expect(await idle()).toBe(small);
    expect(small).toBeLessThanOrEqual(3 * 20 + 5);
  });

  it("cost a few rows for each closed upload when there are many", async () => {
    await run(d1, [versions(0, 3_000)]);
    let from = 0;
    for (const closed of [200, 2_000]) {
      const state = "case i % 3 when 0 then 'aborted' when 1 then 'failed' else 'expired' end";
      // Half of their versions are still there: committed by another upload, so never due.
      await run(d1, [
        uploads(from, closed, state, "case i % 2 when 0 then 'v' else 'gone' end || i"),
      ]);
      from = closed;
      expect(await idle()).toBeLessThanOrEqual(3 * closed + 5);
    }
  });

  it("are the ones the previous statement chose, all of them, a bounded number a run", async () => {
    await run(d1, [
      versions(
        0,
        600,
        "case i * 7 % 4 when 0 then 'committed' when 1 then 'ready' else 'uploading' end",
      ),
      uploads(
        0,
        500,
        "case i * 11 % 7 when 0 then 'uploading' when 1 then 'verifying' when 2 then 'ready' when 3 then 'committed' when 4 then 'failed' when 5 then 'aborted' else 'expired' end",
      ),
      // A version named by a second upload, closed or not, is chosen once.
      uploads(
        500,
        600,
        "case i % 2 when 0 then 'aborted' else 'committed' end",
        "'v' || (i - 400)",
      ),
    ]);
    const before = await ids(d1, "select id from versions order by id");
    const due = await ids(d1, OLD_CHOICE);
    expect(due.length).toBeGreaterThan(80);
    const { database } = metered(d1);
    for (let left = due.length; left > 0; left -= 40) {
      expect(await pruneVersions(database, env.ARTIFACTS, NOW, 40, region)).toEqual({
        processed: Math.min(40, left),
      });
    }
    expect(await ids(d1, OLD_CHOICE)).toEqual([]);
    const gone = new Set(due);
    expect(await ids(d1, "select id from versions order by id")).toEqual(
      before.filter((id) => !gone.has(id)),
    );
  }, 60_000);
});
