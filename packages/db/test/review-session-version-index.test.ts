// Deleting a version cascades to the review sessions that pin it. Without an index on the foreign
// key, SQLite reads every live session of every artifact to find them, for each version deleted.
import { env } from "cloudflare:test";
import { expect, it } from "vitest";

const NOW = 1_794_139_200_000;

it("deletes a version and its review sessions without reading the other live ones", async () => {
  const cost = async (id: string, others: number) => {
    const add = (count: number, version: string) =>
      env.DB.prepare(
        `with recursive s(i) as (select 1 union all select i + 1 from s where i < ${count}) insert into review_sessions (id, artifact_id, version_id, user_id, auth_session_id, expires_at, created_at) select ?1 || i, ?2, ?1, 'u' || i, 's' || i, ${NOW}, 1 from s`,
      ).bind(version, id);
    const version = (name: string, number: number) =>
      env.DB.prepare(
        "insert into versions (id, artifact_id, number, author_id, state, entrypoint, published_bytes) values (?, ?, ?, 'u', 'committed', 'index.html', 1)",
      ).bind(name, id, number);
    await env.DB.batch([
      env.DB.prepare("delete from artifacts"),
      env.DB.prepare(
        "insert into artifacts (id, owner_id, type, name, state) values (?, 'u', 'site', 'Plan', 'active')",
      ).bind(id),
      version(`${id}_old`, 1),
      version(`${id}_now`, 2),
      add(3, `${id}_old`),
      add(others, `${id}_now`),
    ]);
    const { meta } = await env.DB.prepare("delete from versions where id = ?")
      .bind(`${id}_old`)
      .run();
    const left = await env.DB.prepare(
      "select version_id, count(*) as count from review_sessions group by version_id",
    ).all();
    expect(left.results).toEqual([{ version_id: `${id}_now`, count: others }]);
    return meta.rows_read;
  };
  const few = await cost("sessions10", 10);
  expect(await cost("sessions2k", 2000)).toBeLessThanOrEqual(few + 10);
});
