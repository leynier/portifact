// What checking a bearer token costs in D1 (decision 0021). Every API and MCP request with a
// token pays it, so it is pinned: the provider seeds its resource rows once per adapter object,
// and a watched adapter made fresh for each check made it read them again every time.
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_TIME_CLAIM } from "../src/auth/introspection.ts";
import { TERMS_VERSION_CLAIM } from "../src/auth/terms.ts";
import { API_RESOURCE, createHarness, type Harness, MCP_RESOURCE } from "./harness.ts";
import { cliToken, cliTokens, mcpToken, recording } from "./introspection-support.ts";

/** What the check says of a token, with the statements and trips it took. */
async function check(h: Harness, taken: ReturnType<typeof recording>["taken"], token: string) {
  taken();
  const payload = (await h.auth.api.introspectBearer({
    headers: new Headers({ authorization: `Bearer ${token}` }),
  })) as Record<string, unknown>;
  const { statements, trips } = taken();
  return { payload, statements, cost: [statements.length, trips] };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the D1 cost of checking a token", () => {
  it("reads the provider's resource rows once per instance, not once per check", async () => {
    const { database, taken } = recording(env.DB);
    const h = createHarness({ env: { DB: database } });
    const token = await cliToken(h, "introspection-cost@example.test");
    const warm = async () => {
      const { payload, statements } = await check(h, taken, token);
      expect(payload).toMatchObject({ active: true });
      // The sign-in time still comes with the row the provider read.
      expect(payload[AUTH_TIME_CLAIM]).toBeTypeOf("number");
      return statements;
    };
    await warm();
    const second = await warm();
    const third = await warm();
    // A warm check never seeds: its statements are the same every time, with no repeats beyond
    // the provider's own (the token, its client, its user and the token's resource).
    expect(third).toEqual(second);
    const seeding = second.filter((query) => /from "oauth_resources?"/i.test(query));
    expect(seeding.length, second.join("\n")).toBeLessThanOrEqual(2);
    expect(second.length, second.join("\n")).toBe(WARM_CHECK_STATEMENTS);
  });

  it("keeps concurrent checks apart: each gets its own token's row", async () => {
    const h = createHarness();
    const first = await cliToken(h, "introspection-a@example.test");
    const second = await cliToken(h, "introspection-b@example.test");
    const record = (token: string) =>
      h.auth.api.tokenRecordOf({
        headers: new Headers({ authorization: `Bearer ${token}` }),
      }) as Promise<{ accessId: string } | null>;
    const alone = [await record(first), await record(second)];
    const together = await Promise.all(
      Array.from({ length: 12 }, (_, index) => record(index % 2 === 0 ? first : second)),
    );
    expect(alone[0]?.accessId).not.toBe(alone[1]?.accessId);
    together.forEach((found, index) => {
      expect(found?.accessId).toBe(alone[index % 2]?.accessId);
    });
  });
});

describe("the trips a token check waits for", () => {
  // The reads after the token's row leave together (`readAhead`). A provider upgrade that asks
  // for something else falls back to its own reads, one after another, and also makes the ones
  // started for nothing: both numbers of a pair move, so the shortcut never stops unnoticed.
  it("reads a live token's row, then everything it names at once", async () => {
    const { database, taken } = recording(env.DB);
    const h = createHarness({ env: { DB: database } });
    const cli = await cliToken(h, "trips-cli@example.test");
    const mcp = await mcpToken(h, "trips-mcp@example.test");
    await check(h, taken, cli);
    expect((await check(h, taken, cli)).cost).toEqual([WARM_CHECK_STATEMENTS, 2]);
    // An MCP client's token also names its session.
    expect((await check(h, taken, mcp)).cost).toEqual([WARM_CHECK_STATEMENTS + 1, 2]);
  });

  it("decides each token as the provider does, and spends one read on a dead one", async () => {
    const { database, taken } = recording(env.DB);
    const h = createHarness({ env: { DB: database } });
    const run = (sql: string, ...values: unknown[]) =>
      env.DB.prepare(sql)
        .bind(...values)
        .run();
    const rowOf = async (token: string) => {
      const record = await h.auth.api.tokenRecordOf({
        headers: new Headers({ authorization: `Bearer ${token}` }),
      });
      const row = await env.DB.prepare(
        "select id, client_id, session_id, user_id from oauth_access_tokens where id = ?",
      )
        .bind(record?.accessId)
        .first<{ id: string; client_id: string; session_id: string; user_id: string }>();
      if (!row) throw new Error("the token has no row");
      return row;
    };
    const mcp = async (name: string) => {
      const token = await mcpToken(h, `${name}@example.test`);
      return { token, row: await rowOf(token) };
    };
    // The first check of an instance also reads the configured resources, to seed them.
    await check(h, taken, await cliToken(h, "warm@example.test"));
    const inactive = { active: false };
    const past = Date.now() - 1000;

    // One read, as before: nothing is started for a token that is unknown, expired or revoked.
    expect(await check(h, taken, "unknown")).toMatchObject({ payload: inactive, cost: [1, 1] });
    const refresh = (await cliTokens(h, "refresh-as-access@example.test")).refresh_token ?? "";
    expect(await check(h, taken, refresh)).toMatchObject({ payload: inactive, cost: [1, 1] });
    const expired = await mcp("expired");
    await run("update oauth_access_tokens set expires_at = ? where id = ?", past, expired.row.id);
    expect(await check(h, taken, expired.token)).toMatchObject({
      payload: inactive,
      cost: [1, 1],
    });
    const revoked = await mcp("revoked");
    await run("update oauth_access_tokens set revoked = ? where id = ?", past, revoked.row.id);
    expect(await check(h, taken, revoked.token)).toMatchObject({
      payload: inactive,
      cost: [1, 1],
    });
    // Its rows go with a deleted client or account.
    const orphan = await mcp("deleted-client");
    await run("delete from oauth_clients where client_id = ?", orphan.row.client_id);
    expect(await check(h, taken, orphan.token)).toMatchObject({ payload: inactive, cost: [1, 1] });
    const gone = await mcp("deleted-user");
    await run("delete from users where id = ?", gone.row.user_id);
    expect(await check(h, taken, gone.token)).toMatchObject({ payload: inactive, cost: [1, 1] });

    // In its last millisecond a token is still good, and still answers in two trips.
    const last = await mcp("last-millisecond");
    await run(
      "update oauth_access_tokens set expires_at = ? where id = ?",
      Date.now(),
      last.row.id,
    );
    expect(await check(h, taken, last.token)).toMatchObject({
      payload: { active: true },
      cost: [WARM_CHECK_STATEMENTS + 1, 2],
    });

    // Refused by what the row names: never later than a live token's answer.
    const disabled = await mcp("disabled-client");
    await run("update oauth_clients set disabled = 1 where client_id = ?", disabled.row.client_id);
    const ended = await mcp("ended-session");
    await run("update sessions set expires_at = ? where id = ?", past, ended.row.session_id);
    const nowhere = await mcp("unknown-resource");
    await run(
      "update oauth_access_tokens set resources = ? where id = ?",
      JSON.stringify([`${MCP_RESOURCE}/gone`]),
      nowhere.row.id,
    );
    for (const { token } of [disabled, ended, nowhere]) {
      const answer = await check(h, taken, token);
      expect(answer.payload).toEqual(inactive);
      expect(answer.cost[1]).toBe(2);
    }

    // Each check reads everything again: a client enabled again answers at once.
    await run("update oauth_clients set disabled = 0 where client_id = ?", disabled.row.client_id);
    expect((await check(h, taken, disabled.token)).payload).toMatchObject({
      active: true,
      sub: disabled.row.user_id,
      client_id: disabled.row.client_id,
      sid: disabled.row.session_id,
      aud: MCP_RESOURCE,
    });
    // The account's terms come from the user row of this check.
    await run("update users set terms_version = 'older' where id = ?", disabled.row.user_id);
    expect((await check(h, taken, disabled.token)).payload[TERMS_VERSION_CLAIM]).toBe("older");

    // A shape Portifact never issues keeps the provider's own resource reads.
    await run(
      "update oauth_access_tokens set resources = ? where id = ?",
      JSON.stringify([MCP_RESOURCE, API_RESOURCE]),
      disabled.row.id,
    );
    expect((await check(h, taken, disabled.token)).payload).toMatchObject({
      active: true,
      aud: [MCP_RESOURCE, API_RESOURCE],
    });
  });
});

/** Measured on the release before the watched adapter (v0.32.0): token, client, user, resource x2. */
const WARM_CHECK_STATEMENTS = 5;
