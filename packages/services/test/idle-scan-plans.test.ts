// Two maintenance scans that must read their own partial index, not a wider one the planner
// prefers: the unpinning of lapsed plans and the prune of unused app registrations. An idle run
// reads the same few rows whatever the size of the table, and each still changes exactly what the
// plain condition, kept here as the oracle, selects.
import { env } from "cloudflare:test";
import { globalDb, regionalDb } from "@portifact/db";
import { UNUSED_APP_REGISTRATION_DAYS } from "@portifact/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { pruneAuthRecords } from "../src/auth-records.ts";
import { unpinLapsedPlans } from "../src/plans.ts";
import { DAY, NOW } from "./fixtures.ts";

const CREATED_BEFORE = NOW - UNUSED_APP_REGISTRATION_DAYS * DAY;

/** A handle that adds up the rows D1 reads for the statements that contain `marker`. */
function metered(marker: string) {
  const total = { read: 0, statements: 0 };
  const real = new WeakMap<object, { statement: D1PreparedStatement; query: string }>();
  const add = (query: string | undefined, result: D1Result) => {
    if (!query?.includes(marker)) return;
    total.read += result.meta.rows_read;
    total.statements += 1;
  };
  const wrap = (statement: D1PreparedStatement, query: string): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args), query);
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

const series = (from: number, to: number) =>
  `with recursive s(i) as (select ${from} union all select i + 1 from s where i + 1 < ${to})`;

async function ids(query: string) {
  const { results } = await env.DB.prepare(query).all<{ id: string }>();
  return results.map((row) => row.id);
}

beforeEach(async () => {
  await env.DB.batch(
    [
      "delete from artifacts",
      "delete from owner_plans",
      "delete from maintenance_cursors",
      "delete from lifecycle_events",
      "delete from oauth_consents",
      "delete from oauth_clients where client_id <> 'portifact-cli'",
    ].map((query) => env.DB.prepare(query)),
  );
});

describe("the unpinning of lapsed plans", () => {
  const seed = (from: number, to: number, pinned: string, state: string) =>
    env.DB.prepare(
      `insert into artifacts (id, owner_id, type, name, state, pinned, expires_at, created_at, updated_at) ${series(from, to)} select printf('pin%07d', i), printf('u_%04d', i * 7 % 41), 'site', 'Plan', ${state}, ${pinned}, null, 1, 1 from s`,
    ).run();

  it("reads the same few rows with nothing pinned, whatever the number of artifacts", async () => {
    const reads: number[] = [];
    for (const [from, to] of [
      [0, 300],
      [300, 3_000],
    ] as const) {
      await seed(from, to, "0", "'active'");
      const { database, total } = metered('select distinct "owner_id" from "artifacts"');
      expect(await unpinLapsedPlans(database, NOW)).toEqual({ processed: 0 });
      expect(total.statements).toBe(1);
      reads.push(total.read);
    }
    expect(reads[1]).toBe(reads[0]);
    expect(reads[1]).toBeLessThanOrEqual(3);
  });

  it("unpins what the plain condition selects, in the same order, over as many runs", async () => {
    await seed(
      0,
      400,
      "i * 5 % 7 < 3",
      "case i * 11 % 6 when 0 then 'suspended' when 1 then 'archived' when 2 then 'draft' else 'active' end",
    );
    // Every third owner has a plan that includes pins.
    await env.DB.prepare(
      `insert into owner_plans (owner_id, plan, granted_by, created_at, updated_at) ${series(0, 14)} select printf('u_%04d', i * 3), 'pro', 'test', 1, 1 from s`,
    ).run();
    const expected = await ids(
      "select id from artifacts where pinned = 1 and state = 'active' and owner_id not in (select owner_id from owner_plans) order by owner_id, id",
    );
    const untouched =
      "select id || state || pinned || coalesce(expires_at, '') as id from artifacts where pinned = 1 and (state <> 'active' or owner_id in (select owner_id from owner_plans)) order by id";
    const kept = await ids(untouched);
    expect(expected.length).toBeGreaterThan(50);
    expect(kept.length).toBeGreaterThan(50);
    const { database } = metered("");
    for (let done = 0; done < expected.length; done += 7) {
      const { processed } = await unpinLapsedPlans(database, NOW, 7);
      expect(processed).toBe(Math.min(7, expected.length - done));
      expect(
        await ids(
          "select artifact_id as id from lifecycle_events where event = 'unpinned' order by id",
        ),
      ).toEqual(expected.slice(0, done + 7).sort());
    }
    expect(await unpinLapsedPlans(database, NOW, 7)).toEqual({ processed: 0 });
    expect(await ids(untouched)).toEqual(kept);
  });
});

describe("the prune of unused app registrations", () => {
  const PRUNE = 'delete from "oauth_clients"';
  const seed = (from: number, to: number, user: string, created: string) =>
    env.DB.prepare(
      `insert into oauth_clients (id, client_id, redirect_uris, user_id, created_at) ${series(from, to)} select 'c' || i, 'c' || i, '[]', ${user}, ${created} from s`,
    ).run();

  it("reads the same few rows with nothing due, whatever the number of registrations", async () => {
    const reads: number[] = [];
    for (const [from, to] of [
      [0, 300],
      [300, 3_000],
    ] as const) {
      await seed(from, to, "null", `${CREATED_BEFORE} + i`);
      const { database, total } = metered(PRUNE);
      expect((await pruneAuthRecords(database.global, NOW)).clients).toBe(0);
      expect(total.statements).toBe(1);
      reads.push(total.read);
    }
    expect(reads[1]).toBe(reads[0]);
    expect(reads[1]).toBeLessThanOrEqual(5);
  });

  it("deletes what the plain condition selects, up to its limit a run, and nothing else", async () => {
    await env.DB.prepare(
      "insert or ignore into users (id, name, email, email_verified, created_at, updated_at) values ('u_app', 'App', 'app@example.com', 1, 1, 1)",
    ).run();
    // Owned, undated, recent and exactly at the boundary, among those due.
    await seed(
      0,
      300,
      "case when i % 5 = 0 then 'u_app' end",
      `case i % 7 when 0 then null when 1 then ${NOW} when 2 then ${CREATED_BEFORE} else ${CREATED_BEFORE} - 1 - (i * 37 % 300) end`,
    );
    await env.DB.prepare(
      `insert into oauth_consents (id, client_id, user_id, scopes, created_at, updated_at) ${series(0, 30)} select 'co' || i, 'c' || (i * 10 + 3), 'u_app', '[]', 1, 1 from s`,
    ).run();
    const plain = `select id from oauth_clients where user_id is null and client_id <> 'portifact-cli' and created_at is not null and created_at < ${CREATED_BEFORE} and not exists (select 1 from oauth_consents where oauth_consents.client_id = oauth_clients.client_id) order by id`;
    const due = await ids(plain);
    const before = await ids("select id from oauth_clients order by id");
    expect(due.length).toBeGreaterThan(50);
    const { database } = metered(PRUNE);
    let deleted = 0;
    while (deleted < due.length) {
      const { clients } = await pruneAuthRecords(database.global, NOW, 40);
      expect(clients).toBe(Math.min(40, due.length - deleted));
      deleted += clients;
    }
    expect((await pruneAuthRecords(database.global, NOW, 40)).clients).toBe(0);
    const gone = new Set(due);
    expect(await ids("select id from oauth_clients order by id")).toEqual(
      before.filter((id) => !gone.has(id)),
    );
  });
});
