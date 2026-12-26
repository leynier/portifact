// What the prunes of the delivery logs read when nothing is due: the same few rows whatever the
// size of the log, because rows go oldest first through the index on their time and the read stops
// at the cutoff. And that this order leaves no row behind: a backlog larger than one run's cap
// goes whole, oldest first, whatever the order its rows were written in.
import { env } from "cloudflare:test";
import { AUDIT_STREAM, WEBHOOK_LIMITS } from "@portifact/contracts";
import { globalDb, regionalDb } from "@portifact/db";
import { beforeAll, describe, expect, it } from "vitest";
import { maintainAuditStreams } from "../src/audit-streams.ts";
import { maintainWebhooks } from "../src/webhooks.ts";
import { DAY, NOW, user } from "./fixtures.ts";

/** A handle that adds up the rows D1 read for the deletes from `table`. */
function metered(table: string) {
  const total = { read: 0 };
  const real = new WeakMap<object, { statement: D1PreparedStatement; query: string }>();
  const add = (query: string | undefined, result: D1Result) => {
    if (query?.startsWith(`delete from "${table}"`)) total.read += result.meta.rows_read;
  };
  const wrap = (statement: D1PreparedStatement, query: string): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args), query);
        if (property === "raw") {
          return async () => {
            const result = await target.all<Record<string, unknown>>();
            add(query, result);
            return result.results.map((row) => Object.values(row));
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    real.set(proxy, { statement, query });
    return proxy;
  };
  const binding = new Proxy(env.DB, {
    get(target, property) {
      if (property === "prepare") return (query: string) => wrap(target.prepare(query), query);
      if (property === "batch") {
        return async (statements: D1PreparedStatement[]) => {
          const results = await target.batch(statements.map((s) => real.get(s)?.statement ?? s));
          for (const [i, result] of results.entries()) {
            add(real.get(statements[i] as object)?.query, result);
          }
          return results;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { database: regionalDb(binding, globalDb(binding)), total };
}

type Database = ReturnType<typeof metered>["database"];

interface Prune {
  table: string;
  /** The columns and values of the row `i`, its time bound as `?1 + i * ?2`. */
  insert: string;
  /** Rows from before this are due. */
  cutoff: number;
  run: (db: Database) => Promise<number>;
}

const LOG_CAP = 500;
const PRUNES: Prune[] = [
  {
    table: "webhook_deliveries",
    insert:
      "(webhook_id, owner_id, delivery_id, attempt, at, outcome) select 'wh_prune', 'u_prune', 'd' || i, 1, ?1 + i * ?2, 'delivered'",
    cutoff: NOW - WEBHOOK_LIMITS.logDays * DAY,
    run: async (db) => (await maintainWebhooks(db, NOW)).prunedDeliveries,
  },
  {
    table: "audit_stream_deliveries",
    insert:
      "(stream_id, owner_id, at, outcome, events) select 'as_prune', 'u_prune', ?1 + i * ?2, 'delivered', 1",
    cutoff: NOW - AUDIT_STREAM.logDays * DAY,
    run: async (db) => (await maintainAuditStreams(db, NOW)).prunedDeliveries,
  },
];

/** Adds `count` rows, the first at `first` and each `step` milliseconds after the one before. */
async function add(prune: Prune, count: number, first: number, step: number) {
  await env.DB.prepare(
    `with recursive s(i) as (select 0 union all select i + 1 from s where i + 1 < ${count}) insert into ${prune.table} ${prune.insert} from s`,
  )
    .bind(first, step)
    .run();
}

async function dueTimes(prune: Prune) {
  const { results } = await env.DB.prepare(`select at from ${prune.table} where at < ? order by 1`)
    .bind(prune.cutoff)
    .all<{ at: number }>();
  return results.map((row) => row.at);
}

beforeAll(async () => {
  const owner = await user("Prune");
  await env.DB.batch([
    env.DB.prepare(
      "insert into webhooks (id, owner_id, host, format, events, key_id, url_box, created_via) values ('wh_prune', ?, 'example.com', 'generic', 1, 'k', 'b', 'dashboard')",
    ).bind(owner.id),
    env.DB.prepare(
      "insert into audit_streams (id, owner_id, label, host, key_id, url_box, secret_box, state) values ('as_prune', ?, 'SIEM', 'example.com', 'k', 'b', 'b', 'paused')",
    ).bind(owner.id),
  ]);
});

describe.each(PRUNES)("the prune of $table", (prune) => {
  it("reads the same few rows with nothing due, whatever the table's size", async () => {
    const reads: number[] = [];
    for (const [i, more] of [300, 2_700].entries()) {
      await add(prune, more, prune.cutoff + 1 + i * 1_000, 1);
      const { database, total } = metered(prune.table);
      expect(await prune.run(database)).toBe(0);
      reads.push(total.read);
    }
    expect(reads[0]).toBeGreaterThan(0);
    expect(reads[1]).toBe(reads[0]);
    expect(reads[1]).toBeLessThanOrEqual(5);
  });

  it("deletes a backlog whole, oldest first, up to the cap a run, and nothing newer", async () => {
    const { database } = metered(prune.table);
    const left = async () =>
      (await env.DB.prepare(`select count(*) as n from ${prune.table}`).first<{ n: number }>())?.n;
    const kept = await left();
    // Written newest first, so the order of writing is the opposite of the age.
    const backlog = LOG_CAP * 2 + 100;
    await add(prune, backlog, prune.cutoff - 1, -1);
    const due = await dueTimes(prune);
    expect(due).toHaveLength(backlog);
    expect(await prune.run(database)).toBe(LOG_CAP);
    expect(await dueTimes(prune)).toEqual(due.slice(LOG_CAP));
    expect(await prune.run(database)).toBe(LOG_CAP);
    expect(await prune.run(database)).toBe(100);
    expect(await prune.run(database)).toBe(0);
    expect(await left()).toBe(kept);
  });
});
