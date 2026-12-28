// The early reads of the token check (`readAhead`, src/auth/introspection.ts) decide nothing: the
// provider alone, asked through its own adapter with no early read, is the authority here. The
// check must say what it says for any state of the rows, notice a change that lands
// while it works as the provider would, and never be held up or misled by a read that fails, hangs or comes late.
import { env } from "cloudflare:workers";
import { getOAuthProviderApi, type OAuthOptions, type Scope } from "@better-auth/oauth-provider";
import type { GenericEndpointContext } from "better-auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_TIME_CLAIM, SIGN_IN_METHOD_CLAIM } from "../src/auth/introspection.ts";
import { TERMS_VERSION_CLAIM } from "../src/auth/terms.ts";
import { API_RESOURCE, createHarness, type Harness, MCP_RESOURCE } from "./harness.ts";
import { cliToken, mcpToken, recording } from "./introspection-support.ts";

type Payload = Record<string, unknown>;
type Before = NonNullable<Parameters<typeof recording>[1]>;

const DOCUMENT_CLIENT = "https://claude.ai/oauth/claude-code-client-metadata";
const DOCUMENT = {
  client_id: DOCUMENT_CLIENT,
  client_name: "Claude Code",
  redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
  grant_types: ["authorization_code", "refresh_token"],
  response_types: ["code"],
  token_endpoint_auth_method: "none",
};

const run = (sql: string, ...values: unknown[]) =>
  env.DB.prepare(sql)
    .bind(...values)
    .run();

/** The token check under test. */
const check = (h: Harness, token: string) =>
  h.auth.api.introspectBearer({
    headers: new Headers({ authorization: `Bearer ${token}` }),
  }) as Promise<Payload>;

/** The provider alone: its own reads, one after another, as before the early ones existed. */
async function alone(h: Harness, token: string): Promise<Payload> {
  const context = await h.auth.$context;
  const plugin = context.getPlugin("oauth-provider") as { options: OAuthOptions<Scope[]> } | null;
  if (!plugin) throw new Error("no OAuth provider");
  const provider = getOAuthProviderApi(
    { context } as unknown as GenericEndpointContext,
    plugin.options,
  );
  try {
    return (await provider.validateAccessToken(token)) as Payload;
  } catch {
    return { active: false };
  }
}

/** A harness whose way to the database runs `stage.before`, warm for both ways of checking. */
async function staged(options: Parameters<typeof createHarness>[0] = {}) {
  const stage: { before: Before | undefined } = { before: undefined };
  const { database, taken } = recording(env.DB, (sql, trip) => stage.before?.(sql, trip));
  const h = createHarness({ ...options, env: { DB: database } });
  h.clientMetadata.set(DOCUMENT_CLIENT, DOCUMENT);
  const warm = await cliToken(h, `warm-${crypto.randomUUID()}@example.test`);
  await check(h, warm);
  await alone(h, warm);
  return { h, stage, taken };
}

interface Row {
  id: string;
  client_id: string;
  session_id: string;
  user_id: string;
}

async function rowOf(h: Harness, token: string): Promise<Row> {
  const record = await h.auth.api.tokenRecordOf({
    headers: new Headers({ authorization: `Bearer ${token}` }),
  });
  const row = await env.DB.prepare("select * from oauth_access_tokens where id = ?")
    .bind(record?.accessId)
    .first<Row>();
  if (!row) throw new Error("the token has no row");
  return row;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the token check against the provider alone", () => {
  it("says the same for random states of every kind of client's tokens", async () => {
    const { h, stage } = await staged();
    const tokens = [
      await cliToken(h, "random-cli@example.test"),
      await cliToken(h, "random-cli-2@example.test"),
      await mcpToken(h, "random-mcp@example.test"),
      await mcpToken(h, "random-mcp-2@example.test"),
      await mcpToken(h, "random-document@example.test", DOCUMENT_CLIENT),
    ];
    const rows = await Promise.all(tokens.map((token) => rowOf(h, token)));
    let seed = 20261226;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 2 ** 32;
    };
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)] as T;
    const now = Date.now();
    const ofToken = (column: string, values: readonly unknown[]) => (row: Row) =>
      run(`update oauth_access_tokens set ${column} = ? where id = ?`, pick(values), row.id);
    const later = now + 1e9;
    const changes: ((row: Row) => Promise<unknown>)[] = [
      ofToken("expires_at", [now - 1, now, now + 1, later, later, later, null]),
      ofToken("revoked", [null, null, null, now - 5, 0]),
      ofToken("session_id", [null, ...rows.flatMap((row) => row.session_id ?? [])]),
      ofToken("user_id", [null, ...rows.map((row) => row.user_id)]),
      ofToken("scopes", ['["openid","artifacts:read"]', '["artifacts:read"]', "[]"]),
      ofToken("resources", [
        null,
        "[]",
        ...[[API_RESOURCE], [MCP_RESOURCE], [MCP_RESOURCE, API_RESOURCE], ["https://gone.test/x"]]
          .flatMap((list) => [list, list])
          .map((list) => JSON.stringify(list)),
      ]),
      ofToken("auth_time", [null, now - 5000]),
      ofToken("sign_in_method", [null, "google"]),
      (row) =>
        run(
          "update oauth_clients set disabled = ? where client_id = ?",
          pick([0, 0, 0, 1, null]),
          row.client_id,
        ),
      () => run("update sessions set expires_at = ?", pick([now - 1, now, later, later, later])),
      (row) =>
        run(
          "update users set terms_version = ? where id = ?",
          pick([null, "2026-01-01"]),
          row.user_id,
        ),
      () => run("update oauth_resources set custom_claims = ?", pick([null, '{"x":1}'])),
    ];
    const tables = ["oauth_clients", "sessions", "users", "oauth_resources", "oauth_access_tokens"];
    let active = 0;
    for (let state = 0; state < 200; state += 1) {
      await pick(changes)(pick(rows));
      const broken = random() < 0.15 ? pick(tables) : undefined;
      stage.before = (sql) =>
        broken && sql.includes(`from "${broken}"`)
          ? env.DB.prepare("select * from missing").run()
          : undefined;
      const token = random() < 0.05 ? "unknown" : pick(tokens);
      const {
        [AUTH_TIME_CLAIM]: _at,
        [SIGN_IN_METHOD_CLAIM]: _how,
        ...said
      } = await check(h, token);
      expect(said, `state ${state}`).toEqual(await alone(h, token));
      if (said.active) active += 1;
    }
    // The rows the other tests share, as they were.
    await run("update oauth_resources set custom_claims = null");
    await run("update oauth_clients set disabled = 0");
    // Enough of both answers for the comparison to mean something.
    expect(active).toBeGreaterThan(40);
    expect(active).toBeLessThan(160);
  });
});

describe("a change that lands while a token is being checked", () => {
  /** How each change undoes what the token had, and how an answer that missed it looks. */
  const CHANGES: Record<string, { sql: string; of: keyof Row; undo: string }> = {
    token: {
      sql: "update oauth_access_tokens set revoked = 1 where id = ?",
      undo: "update oauth_access_tokens set revoked = null where id = ?",
      of: "id",
    },
    client: {
      sql: "update oauth_clients set disabled = 1 where client_id = ?",
      undo: "update oauth_clients set disabled = 0 where client_id = ?",
      of: "client_id",
    },
    session: {
      sql: "update sessions set expires_at = 1 where id = ?",
      undo: "update sessions set expires_at = 9999999999999 where id = ?",
      of: "session_id",
    },
    user: {
      sql: "update users set terms_version = 'withdrawn' where id = ?",
      undo: "update users set terms_version = 'accepted' where id = ?",
      of: "user_id",
    },
  };

  it("is missed for fewer trips than by the provider alone", async () => {
    const { h, stage, taken } = await staged();
    const token = await mcpToken(h, "window@example.test");
    const row = await rowOf(h, token);
    await run(CHANGES.user?.undo ?? "", row.user_id);

    /** The most trips, up to the answer, a change can be there without the answer knowing. */
    const missedFor = async (way: typeof check, change: (typeof CHANGES)[string]) => {
      let most = 0;
      for (let at = 1; at <= 6; at += 1) {
        let landed: Promise<unknown> | undefined;
        stage.before = (_sql, trip) => {
          if (trip >= at) landed ??= run(change.sql, row[change.of]);
          return landed;
        };
        taken();
        const said = await way(h, token);
        const { trips } = taken();
        stage.before = undefined;
        await run(change.undo, row[change.of]);
        const missed = said.active === true && said[TERMS_VERSION_CLAIM] !== "withdrawn";
        if (landed && missed) most = Math.max(most, trips - at + 1);
      }
      return most;
    };
    const windows: Record<string, { before: number; now: number }> = {};
    for (const [name, change] of Object.entries(CHANGES)) {
      windows[name] = {
        before: await missedFor(alone, change),
        now: await missedFor(check, change),
      };
    }
    expect(windows).toEqual({
      // Read once, first, by both: a revocation counts from the next check.
      token: { before: 5, now: 1 },
      client: { before: 4, now: 0 },
      session: { before: 3, now: 0 },
      user: { before: 2, now: 0 },
    });
  });

  it("is noticed when it lands while the client's metadata document is fetched", async () => {
    // Between the client's row and the session's, the provider may fetch the document of a client
    // named by its URL, for up to seconds: on every new isolate, and whenever its copy is stale.
    const fetching: { during: (() => Promise<unknown>) | undefined } = { during: undefined };
    const { h } = await staged({ duringMetadataFetch: () => fetching.during?.() });
    const token = await mcpToken(h, "document@example.test", DOCUMENT_CLIENT);
    const row = await rowOf(h, token);
    const stale = () => vi.setSystemTime(Date.now() + 6 * 60_000);
    for (const way of [alone, check]) {
      stale();
      const fetches = h.fetchedMetadata.length;
      expect(await way(h, token)).toMatchObject({ active: true, sub: row.user_id });
      expect(h.fetchedMetadata.length).toBe(fetches + 1);
      stale();
      fetching.during = async () => {
        vi.setSystemTime(Date.now() + 2000);
        await run("update sessions set expires_at = 1 where id = ?", row.session_id);
      };
      expect(await way(h, token), way.name).toEqual({ active: false });
      fetching.during = undefined;
      await run("update sessions set expires_at = 9999999999999 where id = ?", row.session_id);
    }
  });
});

describe("early reads under a failing or slow database", () => {
  it("answers a refusal without waiting for a read that hangs", async () => {
    const { h, stage } = await staged();
    const token = await mcpToken(h, "hangs@example.test");
    const row = await rowOf(h, token);
    await run("update oauth_clients set disabled = 1 where client_id = ?", row.client_id);
    let release = () => {};
    const hung = new Promise<void>((resolve) => {
      release = resolve;
    });
    stage.before = (sql) => (sql.includes('from "sessions"') ? hung : undefined);
    const slow = scheduler.wait(2000).then(() => "still waiting");
    try {
      expect(await Promise.race([check(h, token), slow])).toEqual({ active: false });
    } finally {
      release();
    }
  });

  it("reads again what a slow read made old, and nothing twice once it is fast", async () => {
    const { h, stage, taken } = await staged();
    const token = await mcpToken(h, "late@example.test");
    const row = await rowOf(h, token);
    stage.before = (sql, trip) =>
      trip === 2 && sql.includes('from "oauth_clients"')
        ? scheduler.wait(20).then(() => {
            vi.setSystemTime(Date.now() + 5000);
            return run("update sessions set expires_at = 1 where id = ?", row.session_id);
          })
        : undefined;
    taken();
    expect(await check(h, token)).toEqual({ active: false });
    // The token, the five it started, and the session again, which refuses it.
    expect(taken().statements).toHaveLength(7);
    stage.before = undefined;
    await run("update sessions set expires_at = 9999999999999 where id = ?", row.session_id);
    taken();
    expect(await check(h, token)).toMatchObject({ active: true });
    expect(taken().statements).toHaveLength(6);
  });

  it("keeps checks of one isolate apart, whatever order their reads come back in", async () => {
    const { h, stage } = await staged();
    const tokens = [
      await cliToken(h, "apart-cli@example.test"),
      await mcpToken(h, "apart-mcp@example.test"),
      await mcpToken(h, "apart-document@example.test", DOCUMENT_CLIENT),
      await mcpToken(h, "apart-ended@example.test"),
      "unknown",
    ];
    const ended = await rowOf(h, tokens[3] as string);
    await run("update sessions set expires_at = 1 where id = ?", ended.session_id);
    const expected = await Promise.all(tokens.map((token) => check(h, token)));
    expect(expected.map((said) => said.active)).toEqual([true, true, true, false, false]);
    let reads = 0;
    stage.before = () => scheduler.wait((reads++ * 7) % 11);
    const together = await Promise.all(
      Array.from({ length: 30 }, (_, index) => check(h, tokens[index % 5] as string)),
    );
    together.forEach((said, index) => {
      expect(said).toEqual(expected[index % 5]);
    });
  });
});
