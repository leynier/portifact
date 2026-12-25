// The indexes of migration 0103 under two maintenance scans: an idle run reads the same few
// rows whatever the size of the table, and each selection finds exactly what the statement it
// replaced finds without them (kept here with its bound values and `not indexed`).
import { env } from "cloudflare:test";
import { globalDb, regionalDb } from "@portifact/db";
import { HISTORY_RETENTION_DAYS } from "@portifact/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { pruneGoneHistory } from "../src/history-retention.ts";
import { alignPlanLimits } from "../src/plans.ts";
import { DAY, NOW } from "./fixtures.ts";

interface Ran {
  query: string;
  args: unknown[];
  read: number;
}

/** A handle that records each statement with the rows D1 read for it. */
function metered(regional: D1Database = env.DB) {
  const ran: Ran[] = [];
  type Known = { statement: D1PreparedStatement; query: string; args: unknown[] };
  const real = new WeakMap<object, Known>();
  const wrap = (known: Known): D1PreparedStatement => {
    const { statement, query, args } = known;
    const proxy = new Proxy(statement, {
      get(target, property) {
        if (property === "bind") {
          return (...values: unknown[]) =>
            wrap({ statement: target.bind(...values), query, args: values });
        }
        if (property === "raw" || property === "all") {
          return async () => {
            const result = await target.all<Record<string, unknown>>();
            ran.push({ query, args, read: result.meta.rows_read });
            if (property === "all") return result;
            // `raw` has no metadata and `all` merges columns of one name: a read runs again.
            if (/^\s*select/i.test(query)) return target.raw();
            return result.results.map((row) => Object.values(row));
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    real.set(proxy, known);
    return proxy;
  };
  const record = (database: D1Database) =>
    new Proxy(database, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => wrap({ statement: target.prepare(query), query, args: [] });
        }
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            const known = statements.map((statement) => real.get(statement) as Known);
            const results = await target.batch(known.map(({ statement }) => statement));
            for (const [i, result] of results.entries()) {
              const { query, args } = known[i] as Known;
              ran.push({ query, args, read: result.meta.rows_read });
            }
            return results;
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  const global = record(env.DB);
  const database = regionalDb(regional === env.DB ? global : record(regional), globalDb(global));
  /** The statements that contain `text`. */
  const of = (text: string) => ran.filter(({ query }) => query.includes(text));
  return { database, of };
}

const series = (from: number, to: number) =>
  `with recursive s(i) as (select ${from} union all select i + 1 from s where i + 1 < ${to})`;
const run = (queries: string[], d1: D1Database = env.DB) =>
  d1.batch(queries.map((query) => d1.prepare(query)));
async function column(query: string, args: unknown[] = [], d1: D1Database = env.DB) {
  return (
    await d1
      .prepare(query)
      .bind(...args)
      .raw<[string]>()
  ).map(([first]) => first);
}

beforeEach(async () => {
  for (const d1 of [env.DB, env.DB_EU]) {
    await run(
      [
        "artifacts",
        "owner_plans",
        "account_usage",
        "annotation_usage",
        "legal_holds",
        "moderation_decisions",
        "maintenance_cursors",
      ].map((table) => `delete from ${table}`),
      d1,
    );
  }
});

/** The rows each size reads: the same, and few. */
function bounded(reads: number[], most: number) {
  expect(reads).toHaveLength(2);
  expect(reads[1]).toBe(reads[0]);
  expect(reads[1]).toBeLessThanOrEqual(most);
}
const SIZES = [
  [0, 300],
  [300, 3_000],
] as const;

describe("owners off the free limits", () => {
  const PAGE = 'union select "owner_id" from "annotation_usage"';
  const usage = (from: number, to: number, active: string, messages: string) => [
    `insert into account_usage (owner_id, month_started_at, active_limit, bytes_limit) ${series(from, to)} select printf('u_%05d', i), 1, ${active}, case when i % 11 = 0 and ${active} <> 50 then 2500000001 else 2500000000 end from s`,
    `insert into annotation_usage (owner_id, messages_limit, bytes_limit) ${series(from, to)} select printf('u_%05d', i), ${messages}, case when i % 13 = 0 and ${messages} <> 5000 then 1 else 50000000 end from s`,
  ];

  it.each([
    ["one database", env.DB, "default"],
    ["a separate regional database", env.DB_EU, "eu"],
  ] as const)(
    "are looked for in a few rows whatever the number of owners, with %s",
    async (_, d1, region) => {
      const reads: number[] = [];
      for (const [from, to] of SIZES) {
        await run(usage(from, to, "50", "5000"), d1);
        const { database, of } = metered(d1);
        expect(await alignPlanLimits(database, NOW, 50, region)).toEqual({ processed: 0 });
        expect(of(PAGE)).toHaveLength(1);
        reads.push(of(PAGE)[0]?.read ?? -1);
      }
      bounded(reads, 5);
    },
  );

  it.each([
    ["one database", env.DB, "default"],
    ["a separate regional database", env.DB_EU, "eu"],
  ] as const)(
    "are the ones the previous statement chose, in order, with %s",
    async (_, d1, region) => {
      await run(
        usage(
          0,
          900,
          "case when i % 7 = 0 then 50 + i else 50 end",
          "case when i % 5 = 0 then i else 5000 end",
        ),
        d1,
      );
      const old = await column(
        'select "owner_id" from (select "owner_id" from "account_usage" not indexed where "active_limit" <> ? or "bytes_limit" <> ? union select "owner_id" from "annotation_usage" not indexed where "messages_limit" <> ? or "bytes_limit" <> ?) order by "owner_id"',
        [50, 2_500_000_000, 5_000, 50_000_000],
        d1,
      );
      expect(old.length).toBeGreaterThan(200);
      const { database, of } = metered(d1);
      // Enough pages for one pass; nothing is written, so every page is read.
      await alignPlanLimits(database, NOW, 1_000, region, { pageSize: 60, maxPages: 20 });
      const pages = of(PAGE);
      expect(pages.length).toBeGreaterThan(3);
      // The first page reads its cursor from the table, empty then and now.
      await run(["delete from maintenance_cursors"], d1);
      await run(["delete from account_usage", "delete from annotation_usage"], d1);
      await run(
        usage(
          0,
          900,
          "case when i % 7 = 0 then 50 + i else 50 end",
          "case when i % 5 = 0 then i else 5000 end",
        ),
        d1,
      );
      const found: string[] = [];
      for (const { query, args } of pages) found.push(...(await column(query, args, d1)));
      expect(found).toEqual(old);
    },
  );
});

describe("operator decisions past their retention", () => {
  const CUTOFF = NOW - HISTORY_RETENTION_DAYS * DAY;
  const PRUNE = 'delete from "moderation_decisions"';
  const decisions = (from: number, to: number, created: string) =>
    `insert into moderation_decisions (id, target_kind, target_id, owner_id, action, source, facts, notice, created_at) ${series(from, to)} select 'd' || i, case when i % 3 = 0 then 'brand' else 'artifact' end, printf('target%04d', i % 20), 'u', 'suspend', 'review', 'f', 'sent', ${created} from s`;

  it("are looked for in a few rows whatever the number of decisions", async () => {
    const reads: number[] = [];
    for (const [from, to] of SIZES) {
      await run([decisions(from, to, `${CUTOFF} + ${DAY} + i`)]);
      const { database, of } = metered();
      await pruneGoneHistory(database, NOW);
      expect(of(PRUNE)).toHaveLength(1);
      reads.push(of(PRUNE)[0]?.read ?? -1);
    }
    bounded(reads, 3);
  });

  it("are the ones the plain condition selects, without those held or of an artifact that exists, up to the cap a run", async () => {
    await run([
      decisions(0, 600, `${CUTOFF} + (i * 37 % 600) * 1000 - 400000`),
      "insert into artifacts (id, owner_id, type, name, state) values ('target0004', 'o', 'site', 'A', 'suspended'), ('target0005', 'o', 'site', 'A', 'suspended'), ('target0006', 'p', 'site', 'A', 'active')",
      "insert into legal_holds (id, artifact_id, owner_id, reason, ground, created_at) values ('h1', 'target0004', 'o', 'other', 'g', 1), ('h2', 'target0005', 'o', 'other', 'g', 1)",
    ]);
    const before = await column("select id from moderation_decisions order by id");
    const due = await column(
      "select id from moderation_decisions not indexed where created_at < ? and target_id not in ('target0004', 'target0005') and not (target_kind = 'artifact' and target_id = 'target0006') order by id",
      [CUTOFF],
    );
    expect(due.length).toBeGreaterThan(200);
    const { database } = metered();
    const caps = { artifacts: 90, rows: 100 };
    for (let left = due.length; left > 0; left -= caps.rows) {
      await pruneGoneHistory(database, NOW, caps);
      const now = await column("select id from moderation_decisions");
      expect(before.length - now.length).toBe(due.length - Math.max(0, left - caps.rows));
    }
    const gone = new Set(due);
    expect(await column("select id from moderation_decisions order by id")).toEqual(
      before.filter((id) => !gone.has(id)),
    );
  });
});
