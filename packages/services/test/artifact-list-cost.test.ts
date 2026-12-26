// What a page of the artifact list costs and answers whatever the owner's size: the page is chosen
// first and its activity read for its rows only, and the count of retained versions, which has its
// own SQL form, equals the one retention condition (packages/services/src/retention.ts).
import { env } from "cloudflare:test";
import type { ArtifactListFilters } from "@portifact/contracts";
import { globalDb, regionalDb, regionsFromEnv, schema } from "@portifact/db";
import { type Actor, personalActor, type VersionRetention } from "@portifact/domain";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { type ListedArtifact, listArtifacts } from "../src/artifacts.ts";
import { retainedVersionCountSql, retainedVersionSql } from "../src/retention.ts";
import { DAY, db, NOW, value } from "./fixtures.ts";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const pick = <T>(rand: () => number, from: readonly T[]) =>
  from[Math.floor(rand() * from.length)] as T;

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

/** Inserts rows of a table many at a time, through one JSON parameter per statement. */
async function insertRows(d1: D1Database, table: string, rows: Record<string, unknown>[]) {
  const columns = Object.keys(rows[0] ?? {});
  for (let at = 0; at < rows.length; at += 500) {
    await d1
      .prepare(
        `insert into ${table} (${columns.join(", ")}) select ${columns.map((c) => `value ->> '${c}'`).join(", ")} from json_each(?)`,
      )
      .bind(JSON.stringify(rows.slice(at, at + 500)))
      .run();
  }
}

const artifactRow = (rand: () => number, ownerId: string, i: number, more: object = {}) => ({
  id: Array.from({ length: 10 }, () => pick(rand, [...ALPHABET])).join(""),
  owner_id: ownerId,
  type: "site",
  name: `Artifact ${i}`,
  state: "active",
  current_version_id: null as string | null,
  created_at: NOW - 60 * DAY,
  // Oldest first, so every row enters the running top of a sort by the last update.
  updated_at: NOW - 30 * DAY + i,
  ...more,
});

const versionRow = (artifactId: string, number: number, more: object = {}) => ({
  id: `ver_${artifactId}_${number}`,
  artifact_id: artifactId,
  number,
  author_id: "u_author",
  state: "committed",
  entrypoint: "index.html",
  published_bytes: 100 * number,
  created_at: NOW - 60 * DAY,
  superseded_at: null as number | null,
  ...more,
});

/** `count` artifacts of a new owner on Pro, each with `versions` versions, all retained. */
async function owner(count: number, versions: number) {
  const id = `u_${crypto.randomUUID()}`;
  await db()
    .insert(schema.ownerPlans)
    .values({ ownerId: id, plan: "pro", seats: 1, grantedBy: "test", updatedAt: NOW });
  const rand = random(count * 100 + versions);
  const artifacts = Array.from({ length: count }, (_, i) => artifactRow(rand, id, i));
  const history = artifacts.flatMap((artifact) =>
    Array.from({ length: versions }, (_, i) =>
      versionRow(artifact.id, i + 1, i + 1 < versions ? { superseded_at: NOW - DAY + i } : {}),
    ),
  );
  for (const artifact of artifacts) {
    artifact.current_version_id = `ver_${artifact.id}_${versions}`;
  }
  await insertRows(env.DB, "artifacts", artifacts);
  await insertRows(env.DB, "versions", history);
  return id;
}

/** Lists a first page and gives the rows D1 read for the list's own statement. */
async function pageCost(ownerId: string, limit: number) {
  const statements: { query: string; params: unknown[] }[] = [];
  const recording = new Proxy(env.DB, {
    get(target, key) {
      if (key === "prepare") {
        return (query: string) =>
          new Proxy(target.prepare(query), {
            get(statement, property) {
              const real = Reflect.get(statement, property, statement);
              if (property === "bind") {
                return (...params: unknown[]) => {
                  statements.push({ query, params });
                  return real.apply(statement, params);
                };
              }
              return typeof real === "function" ? real.bind(statement) : real;
            },
          });
      }
      const real = Reflect.get(target, key, target);
      return typeof real === "function" ? real.bind(target) : real;
    },
  });
  const page = value(
    await listArtifacts(regionalDb(recording, globalDb(recording)), {
      actor: personalActor(ownerId),
      limit,
      now: NOW,
    }),
  );
  const list = statements.filter((s) => s.query.includes("annotation_threads"));
  expect(list).toHaveLength(1);
  const [{ query, params }] = list as [(typeof statements)[0]];
  const { meta } = await env.DB.prepare(query)
    .bind(...params)
    .all();
  return { page, read: meta.rows_read };
}

describe("the rows one page of the artifact list reads", () => {
  it("grow with the page and one read per artifact, not with every artifact's activity", async () => {
    const limit = 10;
    const versions = 6;
    const cost = async (count: number) => {
      const { page, read } = await pageCost(await owner(count, versions), limit);
      expect(page.items).toHaveLength(limit);
      expect(page.items.every((item) => item.activity.versions === versions)).toBe(true);
      return read;
    };
    const [small, large] = [await cost(20), await cost(220)];
    // 200 more artifacts: each is read once from its index and once from its row, and sorted.
    expect(large - small).toBeLessThanOrEqual(200 * 3);
  });

  it("grow with an artifact's versions, not with their square", async () => {
    const cost = async (versions: number) => {
      const { page, read } = await pageCost(await owner(5, versions), 10);
      expect(page.items.map((item) => item.activity.versions)).toEqual(Array(5).fill(versions));
      return read;
    };
    const [short, long] = [await cost(10), await cost(50)];
    // 40 more versions on each of 5 artifacts: at most one row, one index entry and one kept row.
    expect(long - short).toBeLessThanOrEqual(5 * 40 * 3);
  });
});

describe("the count of retained versions", () => {
  it("equals the retention condition on random histories, plans and moments", async () => {
    const rand = random(20261225);
    const ownerId = `u_${crypto.randomUUID()}`;
    const artifacts = Array.from({ length: 150 }, (_, i) => artifactRow(rand, ownerId, i));
    const history: ReturnType<typeof versionRow>[] = [];
    for (const artifact of artifacts) {
      const length = Math.floor(rand() * 9);
      // Mostly the usual shape (each version replaced once, in order), and every other one the
      // columns allow: gaps, uncommitted versions, replacements out of order or missing, a current
      // version that says it was replaced, is not the newest, is not committed or is gone.
      const odd = rand() < 0.5;
      const own = Array.from({ length }, (_, i) =>
        versionRow(artifact.id, (i + 1) * (odd ? 2 : 1), {
          state: odd ? pick(rand, ["committed", "committed", "uploading", "expired"]) : "committed",
          superseded_at:
            odd && rand() < 0.3
              ? null
              : odd
                ? NOW - Math.floor(rand() * 12) * DAY
                : i + 1 < length
                  ? NOW - (length - i) * DAY
                  : null,
        }),
      );
      history.push(...own);
      artifact.current_version_id =
        odd && rand() < 0.2
          ? pick(rand, [null, "ver_gone"])
          : (pick(rand, odd ? own : own.slice(-1))?.id ?? null);
    }
    // A current version of another artifact counts for neither.
    const [first, second] = artifacts as [(typeof artifacts)[0], (typeof artifacts)[0]];
    first.current_version_id = history.find((v) => v.artifact_id !== first.id)?.id ?? null;
    expect(first.current_version_id).not.toBeNull();
    expect(second.id).not.toBe(first.id);
    await insertRows(env.DB, "artifacts", artifacts);
    await insertRows(env.DB, "versions", history);

    const id = sql`"artifacts"."id"`;
    const current = sql`"artifacts"."current_version_id"`;
    const plans: VersionRetention[] = [0, 1, 2, 3, 50].flatMap((previousVersions) =>
      [0, 1, 7, 365].map((days) => ({ previousVersions, days })),
    );
    const seen = new Set<number>();
    for (const retention of plans) {
      for (const now of [NOW, NOW + 1, NOW - 3 * DAY]) {
        const rows = await db().all<{ id: string; counted: number; expected: number }>(
          sql`select ${id} as "id", ${retainedVersionCountSql(id, current, retention, now)} as "counted", (select count(*) from "versions" where "versions"."artifact_id" = ${id} and ${retainedVersionSql(current, retention, now)}) as "expected" from "artifacts" where "artifacts"."owner_id" = ${ownerId}`,
        );
        expect(rows).toHaveLength(artifacts.length);
        for (const row of rows) seen.add(row.expected);
        expect(
          rows.filter((row) => row.counted !== row.expected),
          JSON.stringify({ retention, now }),
        ).toEqual([]);
      }
    }
    // The histories reach every count from none to a whole one.
    expect(seen.size).toBeGreaterThanOrEqual(8);
  });
});

describe("the pages of the artifact list", () => {
  const FILTERS: (ArtifactListFilters | undefined)[] = [
    undefined,
    { search: "even" },
    { state: "active" },
    { state: "archived" },
    { type: "markdown" },
    { access: "public" },
    { annotations: "open" },
    { key: "docs/4" },
    { expiring: "soon" },
    { state: "active", type: "site", search: "odd" },
  ];

  it.each(["default", "eu"] as const)(
    "hold every match once, in order, with its own activity, in the %s region",
    async (region) => {
      const rand = random(7);
      const { db: regional } = regionsFromEnv(env).get(region);
      const d1 = region === "eu" ? env.DB_EU : env.DB;
      const ownerId = `ws_${crypto.randomUUID()}`;
      const tokenId = `st_${crypto.randomUUID()}`;
      const artifacts = Array.from({ length: 40 }, (_, i) =>
        artifactRow(rand, ownerId, i, {
          name: `${i % 2 ? "Odd" : "Even"} ${i}`,
          type: pick(rand, ["site", "markdown"]),
          state: pick(rand, ["active", "active", "archived", "draft", "deleted"]),
          access_mode: pick(rand, ["restricted", "public"]),
          annotations: pick(rand, ["off", "open"]),
          external_key: i % 4 ? null : `docs/${i}`,
          created_by: i % 3 ? "u_someone" : tokenId,
          expires_at: NOW + Math.floor(rand() * 6) * DAY,
          // Three share each moment, so the ID breaks ties, also between two pages.
          updated_at: NOW - Math.floor(i / 3),
        }),
      );
      const counts = new Map(artifacts.map((row) => [row.id, Math.floor(rand() * 4)]));
      const history = artifacts.flatMap((row) => {
        const length = counts.get(row.id) as number;
        if (length > 0) row.current_version_id = `ver_${row.id}_${length}`;
        return Array.from({ length }, (_, i) =>
          versionRow(row.id, i + 1, i + 1 < length ? { superseded_at: NOW - DAY } : {}),
        );
      });
      await insertRows(d1, "artifacts", artifacts);
      await insertRows(d1, "versions", history);

      const person: Actor = { ...personalActor("u_admin"), ownerId, region };
      const token = (restriction: NonNullable<Actor["token"]>["restriction"]): Actor => ({
        ...person,
        userId: tokenId,
        role: "editor",
        token: { scopes: ["artifacts:read"], restriction, createdAt: NOW, label: "CI" },
      });
      const actors: [Actor, (row: (typeof artifacts)[0] & Record<string, unknown>) => boolean][] = [
        [person, () => true],
        [token({ kind: "own" }), (row) => row.created_by === tokenId],
        [
          token({ kind: "key", prefix: "docs/1" }),
          (row) => String(row.external_key ?? "").startsWith("docs/1"),
        ],
      ];
      for (const [actor, reaches] of actors) {
        for (const filters of FILTERS) {
          const expected = artifacts
            .filter((row: (typeof artifacts)[0] & Record<string, unknown>) => {
              const f = filters ?? {};
              return (
                reaches(row) &&
                row.state !== "draft" &&
                row.state !== "deleted" &&
                (!f.search || row.name.toLowerCase().includes(f.search)) &&
                (!f.state || row.state === f.state) &&
                (!f.type || row.type === f.type) &&
                (!f.access || row.access_mode === f.access) &&
                (!f.annotations || row.annotations === f.annotations) &&
                (!f.key || row.external_key === f.key) &&
                (!f.expiring ||
                  (row.state === "active" &&
                    Number(row.expires_at) > NOW &&
                    Number(row.expires_at) <= NOW + 3 * DAY))
              );
            })
            .sort((a, b) => b.updated_at - a.updated_at || (a.id < b.id ? 1 : -1))
            .map((row) => [row.id, counts.get(row.id)]);
          const seen: ListedArtifact[] = [];
          let cursor: string | undefined;
          do {
            const page = value(
              await listArtifacts(regional, { actor, cursor, limit: 4, filters, now: NOW }),
            );
            seen.push(...page.items);
            cursor = page.nextCursor ?? undefined;
          } while (cursor);
          expect(
            seen.map((item) => [item.id, item.activity.versions]),
            JSON.stringify({ actor: actor.token?.restriction, filters }),
          ).toEqual(expected);
        }
      }
    },
  );
});
