import { AsyncLocalStorage } from "node:async_hooks";
import { getOAuthProviderApi, type OAuthOptions, type Scope } from "@better-auth/oauth-provider";
import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";

/**
 * The claim the in-process introspection adds to an active token's payload (decision 0021): when
 * the sign-in it descends from happened, in seconds, from the token row the provider just read
 * (`oauth_access_tokens.auth_time`, set by the trigger of migration 0058 and carried through every
 * refresh). Absent when the row does not say. Never sent over HTTP: the endpoint is SERVER_ONLY.
 */
export const AUTH_TIME_CLAIM = "portifact_auth_time";

/**
 * The claim with how the sign-in an active token descends from happened (decision 0021, "SSO
 * required"): `oauth_access_tokens.sign_in_method` from the row the provider just read, set by
 * the trigger of migration 0061. Absent when the row does not say. SERVER_ONLY, like the above.
 */
export const SIGN_IN_METHOD_CLAIM = "portifact_sign_in_method";

/** What the provider's adapter read for the token, captured as it read it: no read is added. */
interface Seen {
  authTime?: unknown;
  signInMethod?: unknown;
  id?: unknown;
  refreshId?: unknown;
  /** The user read the provider makes, which goes through its internal adapter. */
  findUser: (id: string) => Promise<unknown>;
  /** Reads started before the provider asked, by the exact query; each answers one ask. */
  ahead: Map<string, { answer: Promise<unknown>; at: number }>;
}

/** The token row the call in progress is waiting for; one store per validation. */
const seenByCall = new AsyncLocalStorage<Seen>();

type Adapter = GenericEndpointContext["context"]["adapter"];
const watchedAdapters = new WeakMap<Adapter, Adapter>();
const watchedContexts = new WeakMap<object, GenericEndpointContext["context"]>();

/**
 * How old a started read may be when the provider asks for it. The provider can stop for seconds
 * between two reads (fetching the metadata document of a client named by its URL, or a slow
 * database); a session that ended meanwhile must still be noticed, so it then reads for itself.
 */
const AHEAD_MS = 1000;

/** The read just started for exactly this query, handed over once, or the provider's own read. */
function ask<T>(query: readonly [string, unknown], read: () => Promise<T>): Promise<T> {
  const ahead = seenByCall.getStore()?.ahead;
  const key = JSON.stringify(query);
  const started = ahead?.get(key);
  ahead?.delete(key);
  if (!started || Date.now() - started.at > AHEAD_MS) return read();
  return started.answer as Promise<T>;
}

/**
 * Starts together the reads the provider makes one after another once it holds a live token's
 * row: its client, its session, its user and its resource (twice, as the provider asks). It
 * decides nothing: the provider still asks, checks and orders everything itself, and a query
 * that is not exactly one of these (another provider version) runs as if this did not exist. An
 * expired or revoked token starts nothing, so it costs its one read; introspection-cost.test.ts
 * fails when a provider upgrade stops asking for these, and introspection-provider.test.ts holds
 * the check to what the provider says alone.
 */
function readAhead(adapter: Adapter, seen: Seen, row: Record<string, unknown>): void {
  if (row.revoked || !(row.expiresAt instanceof Date) || row.expiresAt.getTime() < Date.now()) {
    return;
  }
  const start = (query: readonly [string, unknown], read: () => Promise<unknown>) => {
    const answer = read();
    // A failure belongs to the provider's ask, if it comes: never an unhandled rejection.
    answer.catch(() => {});
    seen.ahead.set(JSON.stringify(query), { answer, at: Date.now() });
  };
  const one = (model: string, field: string, value: unknown) => {
    if (typeof value !== "string") return;
    const query = { model, where: [{ field, value }] };
    start(["findOne", query], () => adapter.findOne(query));
  };
  one("oauthClient", "clientId", row.clientId);
  one("session", "id", row.sessionId);
  const { userId, resources } = row;
  if (typeof userId === "string") start(["findUserById", userId], () => seen.findUser(userId));
  // Portifact's tokens are for one resource; any other shape keeps the provider's own reads.
  if (Array.isArray(resources) && resources.length === 1) {
    one("oauthResource", "identifier", resources[0]);
    const query = {
      model: "oauthResource",
      where: [{ field: "identifier", operator: "in" as const, value: resources as string[] }],
    };
    start(["findMany", query], () => adapter.findMany(query));
  }
}

/**
 * The adapter that remembers the access token row the provider reads and answers from the reads
 * that row started (`readAhead`), one per underlying adapter and never one per call: the provider
 * keys what it does once per instance (seeding its resource rows) on the adapter object, so a
 * fresh adapter per request made it read every resource again on every token check, two D1 reads
 * per bearer request.
 */
function watchedAdapter(adapter: Adapter): Adapter {
  const known = watchedAdapters.get(adapter);
  if (known) return known;
  const findOne: Adapter["findOne"] = async (query) => {
    const row = await ask(["findOne", query], () =>
      adapter.findOne<Record<string, unknown>>(query),
    );
    const seen = seenByCall.getStore();
    if (seen && query.model === "oauthAccessToken" && row) {
      seen.authTime = row.authTime;
      seen.signInMethod = row.signInMethod;
      seen.id = row.id;
      seen.refreshId = row.refreshId;
      readAhead(adapter, seen, row);
    }
    return row as never;
  };
  const findMany: Adapter["findMany"] = (query) =>
    ask(["findMany", query], () => adapter.findMany(query));
  const watched = Object.create(adapter, {
    findOne: { value: findOne },
    findMany: { value: findMany },
  }) as Adapter;
  watchedAdapters.set(adapter, watched);
  return watched;
}

/**
 * The context the provider validates with: a view over the endpoint's context whose adapter is
 * the watched one (and the internal adapter's user lookup with it), so nothing else about it
 * changes. Stable per auth context, like its adapter.
 */
export function watching(ctx: GenericEndpointContext): GenericEndpointContext {
  let context = watchedContexts.get(ctx.context);
  if (!context) {
    const users = ctx.context.internalAdapter;
    const findUserById: typeof users.findUserById = (id) =>
      ask(["findUserById", id], () => users.findUserById(id));
    context = Object.create(ctx.context, {
      adapter: { value: watchedAdapter(ctx.context.adapter) },
      internalAdapter: { value: Object.create(users, { findUserById: { value: findUserById } }) },
    }) as GenericEndpointContext["context"];
    watchedContexts.set(ctx.context, context);
  }
  return Object.create(ctx, { context: { value: context } }) as GenericEndpointContext;
}

/** Validates a token with the provider and says which token row it read doing so. */
async function validate(
  ctx: GenericEndpointContext,
  providerOptions: OAuthOptions<Scope[]>,
  token: string,
) {
  const seen: Seen = {
    findUser: (id) => ctx.context.internalAdapter.findUserById(id),
    ahead: new Map(),
  };
  const provider = getOAuthProviderApi(watching(ctx), providerOptions);
  // A refusal does not wait for what it never asked: a read that hangs must not hold it.
  const payload = await seenByCall.run(seen, () => provider.validateAccessToken(token));
  return { payload, seen };
}

function seconds(value: unknown): number | undefined {
  const ms =
    value instanceof Date ? value.getTime() : typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : undefined;
}

// Resource servers (API and MCP) live in the same Worker as the authorization server, so they
// validate opaque access tokens in process instead of calling the HTTP introspection
// endpoint with client credentials. The endpoint is SERVER_ONLY: it is reachable through
// auth.api but never over HTTP. It receives the provider's resolved options, which the
// oauthProvider() plugin exposes as `options`.
export function inProcessIntrospection(providerOptions: OAuthOptions<Scope[]>) {
  return {
    id: "portifact-in-process-introspection",
    // The token row's sign-in time (migration 0058), so the adapter returns it with the row the
    // provider reads; the provider never writes it, the trigger does.
    schema: {
      oauthAccessToken: {
        modelName: "oauthAccessToken",
        fields: {
          authTime: { type: "date", required: false, input: false },
          // How that sign-in happened (migration 0061), for "SSO required" (decision 0021).
          signInMethod: { type: "string", required: false, input: false },
        },
      },
    },
    endpoints: {
      introspectBearer: createAuthEndpoint(
        "/portifact/introspect",
        { method: "POST", requireHeaders: true, metadata: { SERVER_ONLY: true } },
        async (ctx) => {
          const token = bearerToken(ctx.headers.get("authorization"));
          if (!token) {
            throw new APIError("UNAUTHORIZED", { error: "invalid_request" });
          }
          try {
            const { payload, seen } = await validate(
              ctx as GenericEndpointContext,
              providerOptions,
              token,
            );
            const active = payload.active === true;
            const authTime = active ? seconds(seen.authTime) : undefined;
            const method =
              active && typeof seen.signInMethod === "string" ? seen.signInMethod : undefined;
            return ctx.json({
              ...payload,
              ...(authTime === undefined ? {} : { [AUTH_TIME_CLAIM]: authTime }),
              ...(method === undefined ? {} : { [SIGN_IN_METHOD_CLAIM]: method }),
            });
          } catch {
            // Unknown, malformed or foreign tokens are simply inactive.
            return ctx.json({ active: false });
          }
        },
      ),
      // The rows of an active access token and of the refresh token it came with, found by the
      // provider's own lookup of the token (decision 0021): the device exchange writes the
      // approving session's sign-in onto exactly these rows. SERVER_ONLY, never over HTTP.
      tokenRecordOf: createAuthEndpoint(
        "/portifact/token-record",
        { method: "POST", requireHeaders: true, metadata: { SERVER_ONLY: true } },
        async (ctx) => {
          const token = bearerToken(ctx.headers.get("authorization"));
          if (!token) return ctx.json(null);
          try {
            const { payload, seen } = await validate(
              ctx as GenericEndpointContext,
              providerOptions,
              token,
            );
            if (payload.active !== true || typeof seen.id !== "string") return ctx.json(null);
            return ctx.json({
              accessId: seen.id,
              refreshId: typeof seen.refreshId === "string" ? seen.refreshId : null,
            });
          } catch {
            return ctx.json(null);
          }
        },
      ),
    },
  } satisfies BetterAuthPlugin;
}

export function bearerToken(header: string | null): string | undefined {
  const match = header?.match(/^Bearer ([A-Za-z0-9._~+/-]+=*)$/);
  return match?.[1];
}
