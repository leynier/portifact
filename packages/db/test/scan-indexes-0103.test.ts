// Migration 0103 (the maintenance scans' indexes) over a populated database at the state after
// 0102: it only adds three indexes, so every row and every trigger stays as it was. The partial
// indexes on the usage tables name the free limits, which are the columns' defaults.
import { applyD1Migrations, env } from "cloudflare:test";
import { expect, it } from "vitest";

const NEW = [
  "account_usage_off_free_idx",
  "annotation_usage_off_free_idx",
  "moderation_decisions_created_idx",
];

async function names(db: D1Database, type: "index" | "trigger") {
  const { results } = await db
    .prepare("select name, sql from sqlite_master where type = ? order by name")
    .bind(type)
    .all<{ name: string; sql: string | null }>();
  return results;
}

it("0103 only adds its indexes, and an owner at the default limits is in neither", async () => {
  const db = env.MIGRATION_DB;
  const all = env.TEST_MIGRATIONS;
  const at = all.findIndex((m) => m.name.startsWith("0103_"));
  expect(all[at]?.name).toBe("0103_maintenance_scan_indexes.sql");
  await applyD1Migrations(db, all.slice(0, at));
  await db.batch(
    [
      "insert into artifacts (id, owner_id, type, name) values ('upgrade103', 'owner', 'site', 'A')",
      "insert into account_usage (owner_id, month_started_at) values ('free', 1)",
      "insert into account_usage (owner_id, month_started_at, active_limit) values ('paid', 1, 500)",
      "insert into annotation_usage (owner_id) values ('free')",
      "insert into annotation_usage (owner_id, bytes_limit) values ('paid', 1)",
      "insert into moderation_decisions (id, target_kind, target_id, owner_id, action, source, facts, notice) values ('d1', 'artifact', 'upgrade103', 'owner', 'suspend', 'review', 'f', 'sent')",
    ].map((query) => db.prepare(query)),
  );
  const rows = async () => {
    const out: unknown[] = [];
    for (const table of ["account_usage", "annotation_usage", "moderation_decisions"]) {
      out.push((await db.prepare(`select * from ${table} order by 1`).all()).results);
    }
    return out;
  };
  const [before, triggers, indexes] = [
    await rows(),
    await names(db, "trigger"),
    await names(db, "index"),
  ];
  await applyD1Migrations(db, all.slice(at, at + 1));
  expect(await rows()).toEqual(before);
  expect(await names(db, "trigger")).toEqual(triggers);
  const now = await names(db, "index");
  expect(now.filter((index) => !NEW.includes(index.name))).toEqual(indexes);
  expect(now.map((index) => index.name)).toEqual(expect.arrayContaining(NEW));
  for (const [table, terms] of [
    ["account_usage", "active_limit <> 50 or bytes_limit <> 2500000000"],
    ["annotation_usage", "messages_limit <> 5000 or bytes_limit <> 50000000"],
  ] as const) {
    const { results } = await db
      .prepare(`select owner_id from ${table} indexed by ${table}_off_free_idx where ${terms}`)
      .all();
    expect(results).toEqual([{ owner_id: "paid" }]);
  }
});
