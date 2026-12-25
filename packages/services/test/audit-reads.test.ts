// What reading the audit log costs and that it stays the same log: with one database under both
// handles a page reads its own rows, never the owner's whole history looking for the kinds it
// rarely has, and pages and exports hold the same events in one database and in two. The same for
// an audit stream's polls (decision 0019): they read what is after the position, and only that.
import { env } from "cloudflare:test";
import { AUDIT_KINDS, AUDIT_LIMITS, type AuditFilters, type AuditKind } from "@portifact/contracts";
import { aliasBinding, globalDb, type RegionalDb, regionalDb, schema } from "@portifact/db";
import { personalActor } from "@portifact/domain";
import { describe, expect, it } from "vitest";
import {
  type AuditExport,
  exportAuditLog,
  GLOBAL_AUDIT_KINDS,
  getAuditLog,
  streamEventsAfter,
} from "../src/audit.ts";
import { DAY, grantPlan, NOW, user, value } from "./fixtures.ts";

const LATER = NOW + DAY;

/** One database under both handles, and every statement a call prepares on it. */
function recorded() {
  const statements: { sql: string; params: unknown[] }[] = [];
  const binding = aliasBinding(
    new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") {
          return (sql: string) => {
            const statement = target.prepare(sql);
            const bind = statement.bind.bind(statement);
            statement.bind = (...params: unknown[]) => {
              statements.push({ sql, params });
              return bind(...params);
            };
            return statement;
          };
        }
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    }),
    env.DB,
  );
  return { db: regionalDb(binding, globalDb(binding)), statements };
}

/** The rows D1 reads for the recorded selects of a table, run again. */
async function rowsRead(statements: { sql: string; params: unknown[] }[], table: string) {
  let read = 0;
  for (const { sql, params } of statements) {
    if (!sql.startsWith("select") || !sql.includes(`from "${table}"`)) continue;
    const result = await env.DB.prepare(sql)
      .bind(...params)
      .all();
    read += result.meta.rows_read;
  }
  return read;
}

const ARTIFACTS = 300;

/** An owner with `count` publishes, one a minute, and two old events of kinds it rarely has. */
async function history(count: number) {
  const owner = await user("Ada");
  await grantPlan(owner.id, "enterprise");
  const tag = crypto.randomUUID().slice(0, 6);
  const numbers = (n: number) =>
    `with recursive s(i) as (select 0 union all select i + 1 from s where i + 1 < ${n})`;
  await env.DB.batch([
    env.DB.prepare(
      `${numbers(ARTIFACTS)} insert into artifacts (id, owner_id, type, name, state, access_mode, expires_at, created_at, updated_at) select 'a${tag}' || printf('%03d', i), ?1, 'markdown', 'Plan ' || i, 'active', 'restricted', ?2, ?3, ?3 from s`,
    ).bind(owner.id, NOW + 30 * DAY, NOW),
    env.DB.prepare(
      `${numbers(count)} insert into audit_events (id, owner_id, at, kind, actor_type, actor_id, target_id, artifact_id, detail, recorded_at) select 'ae_${tag}' || i, ?1, ?2 - i * 60000, 'artifact.published', 'user', ?1, null, 'a${tag}' || printf('%03d', i % ${ARTIFACTS}), '{"version":1}', ?2 from s`,
    ).bind(owner.id, NOW),
    env.DB.prepare(
      `insert into audit_events (id, owner_id, at, kind, actor_type, detail, recorded_at) values ('ae_${tag}x', ?1, ?2, 'plan.granted', 'operator', '{}', ?2), ('ae_${tag}y', ?1, ?2, 'plan.removed', 'operator', '{}', ?2)`,
    ).bind(owner.id, NOW - 80 * DAY),
  ]);
  return owner.id;
}

describe("what reading the audit log costs", () => {
  it("reads a page's own rows, at the start and deep in a long history", async () => {
    const limit = 50;
    // The cursor's own event, a page's and the one that says there are more, and the kinds.
    const pageCost = 1 + limit + 1 + AUDIT_KINDS.length;
    for (const count of [200, 3_000]) {
      const ownerId = await history(count);
      const { db, statements } = recorded();
      const actor = personalActor(ownerId);
      let cursor: string | undefined;
      const pages = Math.floor((count * 0.8) / limit);
      for (let page = 0; page < pages; page += 1) {
        statements.length = 0;
        const log = value(await getAuditLog(db, { actor, filters: {}, cursor, limit, now: LATER }));
        expect(log.events).toHaveLength(limit);
        cursor = log.nextCursor ?? undefined;
        if (page > 0 && page < pages - 1) continue;
        const label = `${count} events, page ${page + 1}`;
        expect(await rowsRead(statements, "audit_events"), label).toBeLessThanOrEqual(pageCost);
        // By ID: an entry of the list and an artifact for each name, not all the owner has.
        expect(await rowsRead(statements, "artifacts"), label).toBeLessThanOrEqual(3 * limit);
      }
    }
  });

  it("reads an export's rows a bounded number of times", async () => {
    const count = 3_000;
    const ownerId = await history(count);
    const { db, statements } = recorded();
    const bounds = { rowsPerDatabase: 1_000, pageSize: 250 };
    let cursor: string | undefined;
    let events = 0;
    do {
      const part: AuditExport = value(
        await exportAuditLog(db, {
          actor: personalActor(ownerId),
          format: "jsonl",
          filters: {},
          cursor,
          now: LATER,
          bounds,
        }),
      );
      for await (const chunk of part.lines()) events += chunk.trimEnd().split("\n").length;
      cursor = part.nextCursor ?? undefined;
    } while (cursor !== undefined);
    expect(events).toBe(count + 2);
    // Once to find where each part stops for each side's kinds, once to list, and the kinds.
    expect(await rowsRead(statements, "audit_events")).toBeLessThanOrEqual(4 * count);
  });
});

/** A small deterministic generator, so a failure repeats. */
function random(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * below);
  };
}

const REGIONAL = AUDIT_KINDS.filter((kind) => !GLOBAL_AUDIT_KINDS.includes(kind));

describe("the same log in one database and in two", () => {
  const shapes: [string, () => { regional: D1Database; db: RegionalDb }][] = [
    ["one", () => ({ regional: env.DB, db: regionalDb(env.DB, globalDb(env.DB)) })],
    ["two", () => ({ regional: env.DB_EU, db: regionalDb(env.DB_EU, globalDb(env.DB)) })],
  ];
  describe.each(shapes)("%s", (_, shape) => {
    it.each([1, 2, 3])("pages and exports every event once, in order (seed %i)", async (seed) => {
      const { regional, db } = shape();
      const next = random(seed);
      const owner = await user("Ada");
      await grantPlan(owner.id, "enterprise");
      const tag = crypto.randomUUID().slice(0, 8);
      const targets = ["t_one", "t_two", null];
      const rows = Array.from({ length: 60 }, (_, i) => {
        // Few moments, so ties fall inside pages and on their edges; a side may be rare.
        const kinds = next(6) < seed * 2 - 1 ? GLOBAL_AUDIT_KINDS : REGIONAL;
        return {
          id: `ae_${tag}${String((i * 37) % 60).padStart(2, "0")}`,
          ownerId: owner.id,
          at: NOW - next(12) * 1_000,
          kind: kinds[next(kinds.length)] as AuditKind,
          actorType: "user" as const,
          actorId: next(3) === 0 ? "u_other" : owner.id,
          targetId: targets[next(3)] ?? null,
          artifactId: next(4) === 0 ? "t_one" : null,
          detail: {},
        };
      });
      for (const side of new Set([env.DB, regional])) {
        const held = rows.filter(
          (row) => (GLOBAL_AUDIT_KINDS.includes(row.kind) ? env.DB : regional) === side,
        );
        for (let i = 0; i < held.length; i += 10) {
          await globalDb(side)
            .insert(schema.auditEvents)
            .values(held.slice(i, i + 10));
        }
      }
      const some = [rows[0]?.kind, rows[1]?.kind, rows[2]?.kind] as AuditKind[];
      const filters: AuditFilters[] = [
        {},
        { kinds: some },
        { kinds: GLOBAL_AUDIT_KINDS.slice(0, AUDIT_LIMITS.kindsPerQuery) },
        { actor: "u_other" },
        { target: "t_one" },
        { from: new Date(NOW - 8_000).toISOString(), to: new Date(NOW - 2_000).toISOString() },
      ];
      for (const filter of filters) {
        const expected = rows
          .filter((row) => filter.kinds?.includes(row.kind) ?? true)
          .filter((row) => !filter.actor || row.actorId === filter.actor)
          .filter(
            (row) =>
              !filter.target || row.targetId === filter.target || row.artifactId === filter.target,
          )
          .filter((row) => !filter.from || row.at >= Date.parse(filter.from))
          .filter((row) => !filter.to || row.at < Date.parse(filter.to))
          .sort((x, y) => y.at - x.at || (y.id < x.id ? -1 : 1))
          .map((row) => row.id);
        const label = `seed ${seed} ${JSON.stringify(filter)}`;
        const actor = personalActor(owner.id);
        const limit = 3 + next(9);
        const listed: string[] = [];
        let cursor: string | undefined;
        do {
          const log = value(
            await getAuditLog(db, { actor, filters: filter, cursor, limit, now: NOW }),
          );
          listed.push(...log.events.map((event) => event.id));
          // A full last page names no cursor, so a page after a cursor is never empty.
          expect(log.events.length > 0 || cursor === undefined, label).toBe(true);
          cursor = log.nextCursor ?? undefined;
        } while (cursor !== undefined);
        expect(listed, label).toEqual(expected);
        const bounds = { rowsPerDatabase: 5 + next(15), pageSize: 2 + next(8) };
        let text = "";
        do {
          const part: AuditExport = value(
            await exportAuditLog(db, {
              actor,
              format: "jsonl",
              filters: filter,
              cursor,
              // Its own event is recorded at this moment, after every event listed here.
              now: NOW + 1,
              bounds,
            }),
          );
          for await (const chunk of part.lines()) text += chunk;
          cursor = part.nextCursor ?? undefined;
        } while (cursor !== undefined);
        const exported = text.split("\n").filter(Boolean);
        expect(
          exported.map((line) => (JSON.parse(line) as { id: string }).id),
          label,
        ).toEqual(expected);
      }
    });
  });
});

describe("what a stream's poll costs", () => {
  it("reads what is after the position, never the history before it", async () => {
    const limit = 100;
    for (const count of [200, 3_000]) {
      const owner = await user("Ada");
      const tag = crypto.randomUUID().slice(0, 6);
      await env.DB.prepare(
        `with recursive s(i) as (select 0 union all select i + 1 from s where i + 1 < ${count}) insert into audit_events (id, owner_id, at, kind, actor_type, detail, recorded_at) select 'ae_${tag}' || printf('%05d', i), ?1, ?2 + i, 'artifact.published', 'user', '{"version":1}', ?2 + i from s`,
      )
        .bind(owner.id, NOW - DAY)
        .run();
      const { db, statements } = recorded();
      const poll = (after: { at: number | null; id: string }) =>
        streamEventsAfter(db, { ownerId: owner.id, source: "regional", after, settleMs: 0, limit });
      let after: { at: number | null; id: string } = { at: null, id: "" };
      let sent = 0;
      for (;;) {
        const rows = await poll(after);
        const last = rows.at(-1);
        if (!last) break;
        sent += rows.length;
        after = { at: last.recordedAt, id: last.id };
      }
      expect(sent).toBe(count);
      // Each poll: its events, the one at the position, the one past the range and the kinds.
      const pollCost = 2 + AUDIT_KINDS.length;
      expect(await rowsRead(statements, "audit_events"), `${count} events`).toBeLessThanOrEqual(
        count + (count / limit + 1) * pollCost,
      );
      statements.length = 0;
      expect(await poll(after)).toEqual([]);
      expect(await rowsRead(statements, "audit_events"), `idle after ${count}`).toBeLessThanOrEqual(
        pollCost,
      );
    }
  });
});

describe("a stream's polls while events are written", () => {
  it.each([1, 2, 3, 4])(
    "send each settled event after the position, in order (seed %i)",
    async (seed) => {
      const next = random(seed);
      const owner = await user("Ada");
      const tag = crypto.randomUUID().slice(0, 8);
      const handle = globalDb(env.DB);
      const written: { id: string; kind: AuditKind; recordedAt: number }[] = [];
      const positions = {
        regional: { at: null as number | null, id: "" },
        global: { at: null as number | null, id: "" },
      };
      // The database's clock cannot be moved: "settled" is far behind it, "not settled" ahead.
      let clock = NOW - DAY;
      for (let round = 0; round < 25; round += 1) {
        const rows = Array.from({ length: next(8) }, () => {
          const kinds = next(3) === 0 ? GLOBAL_AUDIT_KINDS : REGIONAL;
          // Mostly the present moment, which ties with the position; some committed late, behind it.
          const recordedAt =
            next(12) === 0 ? Date.now() + DAY : next(5) === 0 ? clock - next(4) : clock;
          return {
            id: `ae_${tag}${String(next(1_000_000)).padStart(6, "0")}${written.length}`,
            ownerId: owner.id,
            // An operator's loop writes events whose own time is long past.
            at: clock - next(3) * DAY,
            kind: kinds[next(kinds.length)] as AuditKind,
            actorType: "user" as const,
            detail: {},
            recordedAt,
          };
        });
        if (rows.length > 0) await handle.insert(schema.auditEvents).values(rows);
        written.push(...rows);
        if (next(2) === 0) clock += next(3);
        for (const source of ["regional", "global"] as const) {
          const after = positions[source];
          const limit = 1 + next(6);
          const expected = written
            .filter((row) => GLOBAL_AUDIT_KINDS.includes(row.kind) === (source === "global"))
            .filter((row) => row.recordedAt <= Date.now())
            .filter(
              (row) =>
                after.at === null ||
                row.recordedAt > after.at ||
                (row.recordedAt === after.at && row.id > after.id),
            )
            .sort((x, y) => x.recordedAt - y.recordedAt || (x.id < y.id ? -1 : 1))
            .slice(0, limit)
            .map((row) => row.id);
          const sent = await streamEventsAfter(handle, {
            ownerId: owner.id,
            source,
            after,
            settleMs: 1_000,
            limit,
          });
          expect(
            sent.map((row) => row.id),
            `seed ${seed}, round ${round}, ${source}`,
          ).toEqual(expected);
          const last = sent.at(-1);
          if (last) positions[source] = { at: last.recordedAt, id: last.id };
        }
      }
      expect(positions.regional.at).not.toBeNull();
      expect(positions.global.at).not.toBeNull();
    },
  );
});
