// What the version pruning scan reads and chooses: rows that grow with the versions, not with the
// square of an artifact's history, and exactly the versions the one retention condition prunes
// (packages/services/src/retention.ts), whatever the history, the plan and its grace.
import { env } from "cloudflare:test";
import { PLAN_GRACE_MS, PLANS } from "@portifact/contracts";
import { globalDb, regionalDb, schema } from "@portifact/db";
import {
  entitlements,
  previousVersionRetained,
  type VersionRetention,
  versionRetention,
} from "@portifact/domain";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { pruneVersions } from "../src/maintenance.ts";
import { previousPrunableChoiceSql, previousPrunableSql } from "../src/retention.ts";
import { DAY, db, NOW } from "./fixtures.ts";

const MINUTE = 60_000;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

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

const pick = <T>(rand: () => number, from: readonly T[]) =>
  from[Math.floor(rand() * from.length)] as T;

/** The `i`-th artifact ID, in the ID format the schema checks. */
const artifactId = (i: number) =>
  Array.from({ length: 10 }, (_, at) => ALPHABET[Math.floor(i / 32 ** (9 - at)) % 32]).join("");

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

/** IDs sort by number, so a selection in ID order takes an artifact's oldest versions first too. */
const versionId = (artifactId: string, number: number) =>
  `ver_${artifactId}_${String(number).padStart(4, "0")}`;

const versionRow = (artifactId: string, number: number, more: object = {}) => ({
  id: versionId(artifactId, number),
  artifact_id: artifactId,
  number,
  author_id: "u_author",
  state: "committed",
  entrypoint: "index.html",
  published_bytes: 0,
  created_at: NOW - 400 * DAY,
  superseded_at: null as number | null,
  ...more,
});

const artifactRow = (id: string, ownerId: string, more: object = {}) => ({
  id,
  owner_id: ownerId,
  type: "site",
  name: "Artifact",
  state: "active",
  current_version_id: null as string | null,
  created_at: NOW - 400 * DAY,
  updated_at: NOW - DAY,
  ...more,
});

interface History {
  plan: "pro" | "team" | null;
  artifacts: number;
  versions: number;
  /** When the newest previous version was replaced; the others a minute before each other. */
  replacedAt: number;
}

/** Runs the scan over `histories` alone, one owner each, in one database or with its own region. */
async function pruneCost(shape: "one" | "separate", histories: History[]) {
  const regional = shape === "one" ? env.DB : env.DB_EU;
  for (const d1 of [env.DB, env.DB_EU]) {
    await d1.batch(
      ["versions", "artifacts", "owner_plans", "maintenance_cursors"].map((table) =>
        d1.prepare(`delete from ${table}`),
      ),
    );
  }
  for (const [o, history] of histories.entries()) {
    const ownerId = `u_${o}_${crypto.randomUUID()}`;
    if (history.plan) {
      await db()
        .global.insert(schema.ownerPlans)
        .values({ ownerId, plan: history.plan, seats: 1, grantedBy: "test", updatedAt: NOW });
    }
    const ids = Array.from({ length: history.artifacts }, (_, i) => artifactId(o * 1000 + i));
    const last = history.versions;
    await insertRows(
      regional,
      "artifacts",
      ids.map((id) => artifactRow(id, ownerId, { current_version_id: versionId(id, last) })),
    );
    await insertRows(
      regional,
      "versions",
      ids.flatMap((id) =>
        Array.from({ length: last }, (_, i) =>
          versionRow(id, i + 1, {
            superseded_at: i + 1 < last ? history.replacedAt - (last - i) * MINUTE : null,
          }),
        ),
      ),
    );
  }
  let read = 0;
  const wrap = (statement: D1PreparedStatement, query: string): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property) {
        const real = Reflect.get(target, property, target);
        if (typeof real !== "function") return real;
        if (property === "bind") {
          return (...args: unknown[]) => wrap(real.apply(target, args), query);
        }
        if (property !== "raw" || !/^select .*"newer"/.test(query)) return real.bind(target);
        return async (...args: unknown[]) => {
          read += (await target.all()).meta.rows_read;
          return real.apply(target, args);
        };
      },
    });
  const recording = (binding: D1Database) =>
    new Proxy(binding, {
      get(target, property) {
        if (property === "prepare") return (query: string) => wrap(target.prepare(query), query);
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
  const global = shape === "one" ? recording(env.DB) : env.DB;
  const database = regionalDb(shape === "one" ? global : recording(regional), globalDb(global));
  const { processed } = await pruneVersions(database, env.ARTIFACTS, NOW);
  const { results } = await regional
    .prepare("select number from versions order by number")
    .all<{ number: number }>();
  return { read, processed, left: results.map((row) => row.number) };
}

describe.each(["one", "separate"] as const)(
  "the rows the version prune reads, %s database",
  (shape) => {
    it("grow with the versions kept, not with their square", async () => {
      const cost = async (versions: number) => {
        const { read, processed } = await pruneCost(shape, [
          { plan: "team", artifacts: 5, versions, replacedAt: NOW - DAY },
        ]);
        expect(processed).toBe(0);
        return read;
      };
      const [short, long] = [await cost(10), await cost(90)];
      // 80 more versions on each of 5 artifacts. The free branch and the plan's read each at most:
      // the version's index entry and row, the artifact's last number and, for the free branch, the
      // two newer versions that rule it out of the free number, and its artifact and plan.
      expect(long - short).toBeLessThanOrEqual(5 * 80 * 10);
    });

    it("are few for an artifact far over its number of versions", async () => {
      const { read, processed, left } = await pruneCost(shape, [
        { plan: null, artifacts: 1, versions: 200, replacedAt: NOW - DAY },
      ]);
      // The oldest go first and the newest are kept; each was chosen by two newer versions.
      expect(processed).toBe(50);
      expect(left).toEqual(Array.from({ length: 150 }, (_, i) => i + 51));
      expect(read).toBeLessThanOrEqual(200 * 6);
    });
  },
);

describe("the versions the scan chooses", () => {
  /** Retentions as plan rows give them: plans, seats, overrides, ends and graces, at `now`. */
  function retentions(rand: () => number, now: number): VersionRetention[] {
    const drawn = Array.from({ length: 12 }, () => {
      const held = pick(rand, ["pro", "team"] as const);
      const until = NOW + Math.floor((rand() - 0.5) * 20) * DAY;
      const override = {
        limits: {
          retainedPreviousVersions: Math.floor(rand() * 8),
          previousVersionRetentionDays: 1 + Math.floor(rand() * 12),
        },
      };
      return versionRetention(
        entitlements(
          {
            plan: pick(rand, ["free", "pro", "team", "enterprise", "unknown"]),
            seats: 1 + Math.floor(rand() * 3),
            validUntil: pick(rand, [null, NOW - DAY, NOW + DAY, NOW - 90 * DAY]),
            overrides: pick(rand, [null, override, override]),
            grace:
              rand() < 0.7
                ? null
                : JSON.stringify([
                    {
                      plan: held,
                      reason: "removed",
                      from: until - PLAN_GRACE_MS,
                      until,
                      limits: {
                        archiveMonths: PLANS[held].limits.archiveMonths,
                        retainedPreviousVersions: 1 + Math.floor(rand() * 9),
                        previousVersionRetentionDays: 1 + Math.floor(rand() * 15),
                        accessLogRetentionDays: PLANS[held].limits.accessLogRetentionDays,
                        auditRetentionDays: PLANS[held].limits.auditRetentionDays,
                      },
                      features: [...PLANS[held].features],
                    },
                  ]),
          },
          now,
        ).limits,
      );
    });
    // And every small number of versions against short and long days, none included.
    return [
      ...drawn,
      ...[0, 1, 2, 3, 7, 50].flatMap((previousVersions) =>
        [0, 2, 365].map((days) => ({ previousVersions, days })),
      ),
    ];
  }

  it("are the ones the retention condition prunes, on random histories, plans and moments", async () => {
    const rand = random(20261226);
    const ownerId = `u_${crypto.randomUUID()}`;
    const artifacts = Array.from({ length: 120 }, (_, i) =>
      artifactRow(artifactId(1_000_000 + i), ownerId),
    );
    const held = new Set<string>();
    const holds: Record<string, unknown>[] = [];
    const history = artifacts.flatMap((artifact) => {
      const { id } = artifact;
      const length = Math.floor(rand() * 12);
      // Half in the usual shape (each version replaced once, in order); half with every other one
      // the columns allow: gaps, uncommitted versions, replacements out of order, missing, exactly
      // at a cutoff, or of the last version too.
      const odd = rand() < 0.5;
      if (rand() < 0.15) {
        const released = rand() < 0.4;
        if (!released) held.add(id);
        // A hold needs its artifact suspended.
        artifact.state = "suspended";
        holds.push({
          id: `hold_${id}`,
          artifact_id: id,
          owner_id: ownerId,
          reason: "other",
          ground: "test",
          created_at: NOW,
          released_at: released ? NOW : null,
        });
      }
      let number = 0;
      return Array.from({ length }, (_, i) => {
        number += odd ? 1 + Math.floor(rand() * 4) : 1;
        return versionRow(id, number, {
          state: odd ? pick(rand, ["committed", "committed", "uploading", "expired"]) : "committed",
          superseded_at: odd
            ? rand() < 0.25
              ? null
              : NOW - Math.floor(rand() * 14) * DAY
            : i + 1 < length
              ? NOW - (length - i) * DAY - Math.floor(rand() * DAY)
              : null,
        });
      });
    });
    await insertRows(env.DB, "artifacts", artifacts);
    await insertRows(env.DB, "versions", history);
    await insertRows(env.DB, "legal_holds", holds);
    expect(held.size).toBeGreaterThan(3);
    expect(holds.length).toBeGreaterThan(held.size);

    const byArtifact = Map.groupBy(history, (row) => row.artifact_id);
    const ids = async (condition: ReturnType<typeof previousPrunableSql>) =>
      (
        await db().all<{ id: string }>(
          sql`select "versions"."id" from "versions" where "versions"."artifact_id" in (select "id" from "artifacts" where "owner_id" = ${ownerId}) and ${condition} order by "versions"."id"`,
        )
      ).map((row) => row.id);
    let some = 0;
    for (const now of [NOW, NOW + 1, NOW - 3 * DAY]) {
      for (const retention of retentions(rand, now)) {
        // The rule itself (packages/domain/src/versions.ts), counted in plain code.
        const expected = history
          .filter((row) => {
            if (row.state !== "committed" || row.superseded_at === null) return false;
            const newer = (byArtifact.get(row.artifact_id) ?? []).filter(
              (other) =>
                other.state === "committed" &&
                other.superseded_at !== null &&
                other.number > row.number,
            ).length;
            const version = { supersededAt: row.superseded_at, newer };
            return !held.has(row.artifact_id) && !previousVersionRetained(version, retention, now);
          })
          .map((row) => row.id)
          .sort();
        const label = JSON.stringify({ retention, now });
        expect(await ids(previousPrunableChoiceSql(retention, now)), label).toEqual(expected);
        expect(await ids(previousPrunableSql(retention, now)), label).toEqual(expected);
        if (expected.length > 0 && expected.length < history.length / 2) some += 1;
      }
    }
    // Most retentions prune some versions and keep others.
    expect(some).toBeGreaterThan(20);
  });
});
