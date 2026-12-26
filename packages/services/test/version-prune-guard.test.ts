// The version prune when its choice is wrong. The scan chooses with a cheaper form of the retention
// condition (`previousPrunableChoiceSql`); here that form is replaced by one that chooses every
// version, and the scan must still delete only what the condition itself prunes, because each delete
// is held to it and to the plan it was decided from (packages/services/src/retention.ts).
import { env } from "cloudflare:test";
import { globalDb, type RegionalDb, regionalDb, schema } from "@portifact/db";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pruneVersions } from "../src/maintenance.ts";
import { previousPrunableChoiceSql } from "../src/retention.ts";
import { DAY, db, NOW } from "./fixtures.ts";
import { raceBeforeStatement, raceGlobalBeforeStatement } from "./race.ts";

vi.mock("../src/retention.ts", async (original) => ({
  ...(await original<typeof import("../src/retention.ts")>()),
  previousPrunableChoiceSql: vi.fn(() => sql`1`),
}));

type Shape = "one" | "separate";
const regional = (shape: Shape) => (shape === "one" ? env.DB : env.DB_EU);

type Version = { state?: "uploading"; replaced: number | null };

/** An artifact of `ownerId` with the given versions, numbered from 1, the last one current. */
async function artifact(
  shape: Shape,
  id: string,
  ownerId: string,
  versions: Version[],
  state: "active" | "suspended" = "active",
) {
  const d1 = regional(shape);
  const ids = versions.map((_, i) => `${id}_${i + 1}`);
  await d1.batch([
    d1
      .prepare(
        "insert into artifacts (id, owner_id, type, name, state, current_version_id, created_at, updated_at) values (?, ?, 'site', 'Artifact', ?, ?, ?, ?)",
      )
      .bind(id, ownerId, state, ids.at(-1), NOW, NOW),
    ...versions.map((version, i) =>
      d1
        .prepare(
          "insert into versions (id, artifact_id, number, author_id, state, entrypoint, published_bytes, created_at, superseded_at) values (?, ?, ?, ?, ?, 'index.html', 0, ?, ?)",
        )
        .bind(ids[i], id, i + 1, ownerId, version.state ?? "committed", NOW, version.replaced),
    ),
  ]);
  return ids;
}

const replaced = (count: number, at: number): Version[] =>
  Array.from({ length: count }, (_, i) => ({ replaced: at + i }));
const CURRENT: Version = { replaced: null };

async function setPlan(ownerId: string, overrides: unknown, updatedAt: number) {
  const values = { plan: "pro" as const, seats: 1, overrides, updatedAt };
  await db()
    .global.insert(schema.ownerPlans)
    .values({ ownerId, grantedBy: "test", ...values })
    .onConflictDoUpdate({ target: schema.ownerPlans.ownerId, set: values });
}

const left = async (shape: Shape) =>
  (
    await regional(shape).prepare("select id from versions order by id").all<{ id: string }>()
  ).results.map((row) => row.id);

/** A handle over the shape's databases that notes the version of every delete the scan tries. */
function noting(shape: Shape, tried: string[]): RegionalDb {
  const binding = new Proxy(regional(shape), {
    get(target, property) {
      if (property === "prepare") {
        return (query: string) => {
          const statement = target.prepare(query);
          if (!/^delete from "versions"/.test(query)) return statement;
          return new Proxy(statement, {
            get(real, name) {
              if (name === "bind") {
                return (...params: unknown[]) => {
                  tried.push(String(params[0]));
                  return real.bind(...params);
                };
              }
              const value = Reflect.get(real, name, real);
              return typeof value === "function" ? value.bind(real) : value;
            },
          });
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return regionalDb(binding, globalDb(shape === "one" ? binding : env.DB));
}

beforeEach(async () => {
  for (const d1 of [env.DB, env.DB_EU]) {
    await d1.batch(
      [
        "delete from legal_holds",
        "delete from versions",
        "delete from artifacts",
        "delete from owner_plans",
        "delete from maintenance_cursors",
        "delete from outbox",
      ].map((query) => d1.prepare(query)),
    );
  }
  vi.mocked(previousPrunableChoiceSql).mockClear();
});

describe.each(["one", "separate"] as const)("a wrong choice, %s database", (shape) => {
  it("deletes only what the retention condition prunes, whatever was chosen", async () => {
    const recent = NOW - DAY;
    const old = NOW - 400 * DAY;
    await setPlan("u_pro", null, NOW);
    const kept = [
      // Two previous versions of a free owner within seven days, and an upload in progress.
      ...(await artifact(shape, "freekeepsa", "u_free", [
        ...replaced(2, recent),
        { state: "uploading", replaced: null },
        CURRENT,
      ])),
      // Far more than the free plan keeps, all inside Pro.
      ...(await artifact(shape, "prokeepsaa", "u_pro", [...replaced(20, NOW - 60 * DAY), CURRENT])),
      // Long past any plan, under a legal hold.
      ...(await artifact(
        shape,
        "heldheldaa",
        "u_free",
        [...replaced(5, old), CURRENT],
        "suspended",
      )),
    ];
    await regional(shape)
      .prepare(
        "insert into legal_holds (id, artifact_id, owner_id, reason, ground, created_at) values ('hold', 'heldheldaa', 'u_free', 'other', 'test', ?)",
      )
      .bind(NOW)
      .run();
    const over = await artifact(shape, "freeoveraa", "u_free", [...replaced(4, recent), CURRENT]);
    const past = await artifact(shape, "propastaaa", "u_pro", [
      ...replaced(2, old),
      ...replaced(1, recent),
      CURRENT,
    ]);
    const prunable = [...over.slice(0, 2), ...past.slice(0, 2)];
    const all = [...kept, ...over, ...past];

    const tried: string[] = [];
    const { processed } = await pruneVersions(noting(shape, tried), env.ARTIFACTS, NOW, 500);
    // Every version was chosen and its delete tried: only the condition on the delete kept them.
    expect(vi.mocked(previousPrunableChoiceSql)).toHaveBeenCalled();
    expect([...tried].sort()).toEqual([...all].sort());
    expect(processed).toBe(prunable.length);
    expect(await left(shape)).toEqual(all.filter((id) => !prunable.includes(id)).sort());
    // And nothing at all once only kept versions are left.
    expect(await pruneVersions(noting(shape, []), env.ARTIFACTS, NOW, 500)).toEqual({
      processed: 0,
    });
  });

  it.each([
    // No plan row when chosen: the free plan's two previous versions.
    ["is granted", null],
    // One previous version when chosen.
    ["is raised", { limits: { retainedPreviousVersions: 1 } }],
  ])("deletes nothing when the owner's plan %s after the choice", async (_, before) => {
    if (before) await setPlan("u_owner", before, NOW);
    const all = await artifact(shape, "changingaa", "u_owner", [
      ...replaced(6, NOW - DAY),
      CURRENT,
    ]);
    let changed = false;
    const change = async () => {
      changed = true;
      await setPlan("u_owner", null, NOW + 5);
    };
    // Right before the first delete, or before the plan is read again for it when the plan is in
    // another database.
    const raced =
      shape === "one"
        ? raceBeforeStatement(/^delete from "versions"/i, change)
        : regionalDb(
            env.DB_EU,
            raceGlobalBeforeStatement(/from "owner_plans" .*"owner_id" = \? limit/i, change),
          );
    expect(await pruneVersions(raced, env.ARTIFACTS, NOW, 500)).toEqual({ processed: 0 });
    expect(changed).toBe(true);
    expect(await left(shape)).toEqual(all);

    // The versions were prunable when chosen: with the plan as it was, the same run deletes them.
    await db().global.delete(schema.ownerPlans);
    if (before) await setPlan("u_owner", before, NOW);
    const { processed } = await pruneVersions(noting(shape, []), env.ARTIFACTS, NOW, 500);
    expect(processed).toBe(before ? 5 : 4);
    expect(await left(shape)).toEqual(all.slice(processed));
  });
});
