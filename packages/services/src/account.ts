// The signed-in user's own browser sessions and connected apps (plan section 5, "Cuenta" in
// section 6). Every query is keyed by the user ID from the session, so a user can only see and
// end their own grants. Better Auth owns these tables: ending sessions goes through Better Auth
// (apps/app), so its session hooks revoke the tokens bound to them; tokens are never exposed.
import { type SignInMethodKind, signInMethodKind } from "@portifact/contracts";
import { type GlobalDb, schema } from "@portifact/db";
import { fail, ok, type Result } from "@portifact/domain";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";

/** Upper bound of sessions listed; older ones still end with "sign out other sessions". */
const SESSION_LIST_LIMIT = 100;

export interface BrowserSessionRow {
  current: boolean;
  userAgent: string | null;
  createdAt: number;
  lastActiveAt: number;
  expiresAt: number;
  /** How the session signed in (decision 0021). */
  signInMethod: SignInMethodKind;
}

export async function listBrowserSessions(
  db: GlobalDb,
  input: { userId: string; currentSessionId: string; now: number },
): Promise<BrowserSessionRow[]> {
  const rows = await db
    .select({
      id: schema.sessions.id,
      userAgent: schema.sessions.userAgent,
      createdAt: schema.sessions.createdAt,
      updatedAt: schema.sessions.updatedAt,
      expiresAt: schema.sessions.expiresAt,
      signInMethod: schema.sessions.signInMethod,
    })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.userId, input.userId),
        gt(schema.sessions.expiresAt, new Date(input.now)),
      ),
    )
    .orderBy(desc(schema.sessions.updatedAt), desc(schema.sessions.id))
    .limit(SESSION_LIST_LIMIT);
  const sessions = rows.map((row) => ({
    current: row.id === input.currentSessionId,
    userAgent: row.userAgent,
    createdAt: row.createdAt.getTime(),
    lastActiveAt: row.updatedAt.getTime(),
    expiresAt: row.expiresAt.getTime(),
    signInMethod: signInMethodKind(row.signInMethod),
  }));
  // The browser asking always comes first.
  return [...sessions.filter((s) => s.current), ...sessions.filter((s) => !s.current)];
}

export interface ConnectedAppRow {
  clientId: string;
  name: string | null;
  /** Resource indicators the live tokens were issued for. */
  resources: string[];
  scopes: string[];
  approvedAt: number;
  lastIssuedAt: number;
  /** Null when some live token never expires. */
  expiresAt: number | null;
  /** How the sign-in its live grants descend from happened; `unknown` when they disagree. */
  signInMethod: SignInMethodKind;
}

interface TokenGroup {
  clientId: string;
  name: string | null;
  scopes: string;
  resources: string | null;
  approvedAt: number;
  lastIssuedAt: number;
  expiresAt: number | null;
  neverExpires: number;
  method: string | null;
}

/** The method every row of a group agrees on, or null (decision 0021). */
const agreedMethod = (
  column:
    | typeof schema.oauthRefreshTokens.signInMethod
    | typeof schema.oauthAccessTokens.signInMethod,
) =>
  sql<string | null>`case when count(distinct coalesce(${column}, '')) = 1 then max(${column}) end`;

/**
 * Apps holding live tokens for the user: an unrevoked, unexpired access token, or a refresh
 * token that is neither revoked nor rotated away. One entry per client, newest activity first.
 */
export async function listConnectedApps(
  db: GlobalDb,
  input: { userId: string; now: number },
): Promise<ConnectedAppRow[]> {
  const now = new Date(input.now);
  const refresh = schema.oauthRefreshTokens;
  const access = schema.oauthAccessTokens;
  const clients = schema.oauthClients;

  const refreshGroups: TokenGroup[] = await db
    .select({
      clientId: refresh.clientId,
      name: clients.name,
      scopes: refresh.scopes,
      resources: refresh.resources,
      // 0 is "not known" (decision 0021, migrations 0058 and 0059), never a date to show.
      approvedAt: sql<number>`min(coalesce(nullif(${refresh.authTime}, 0), ${refresh.createdAt}))`,
      lastIssuedAt: sql<number>`max(${refresh.createdAt})`,
      expiresAt: sql<number | null>`max(${refresh.expiresAt})`,
      neverExpires: sql<number>`max(${refresh.expiresAt} is null)`,
      method: agreedMethod(refresh.signInMethod),
    })
    .from(refresh)
    .innerJoin(clients, eq(clients.clientId, refresh.clientId))
    .where(
      and(
        eq(refresh.userId, input.userId),
        isNull(refresh.revoked),
        isNull(refresh.rotatedAt),
        or(isNull(refresh.expiresAt), gt(refresh.expiresAt, now)),
      ),
    )
    .groupBy(refresh.clientId, refresh.scopes, refresh.resources);

  const accessGroups: TokenGroup[] = await db
    .select({
      clientId: access.clientId,
      name: clients.name,
      scopes: access.scopes,
      resources: access.resources,
      approvedAt: sql<number>`min(${access.createdAt})`,
      lastIssuedAt: sql<number>`max(${access.createdAt})`,
      expiresAt: sql<number | null>`max(${access.expiresAt})`,
      neverExpires: sql<number>`0`,
      method: agreedMethod(access.signInMethod),
    })
    .from(access)
    .innerJoin(clients, eq(clients.clientId, access.clientId))
    .where(
      and(
        eq(access.userId, input.userId),
        isNull(access.revoked),
        // Better Auth treats an access token without an expiry as inactive.
        gt(access.expiresAt, now),
      ),
    )
    .groupBy(access.clientId, access.scopes, access.resources);

  const apps = new Map<
    string,
    Omit<ConnectedAppRow, "signInMethod"> & { neverExpires: boolean; methods: Set<string | null> }
  >();
  for (const group of [...refreshGroups, ...accessGroups]) {
    const app = apps.get(group.clientId) ?? {
      clientId: group.clientId,
      name: group.name,
      resources: [],
      scopes: [],
      approvedAt: group.approvedAt,
      lastIssuedAt: group.lastIssuedAt,
      expiresAt: group.expiresAt,
      neverExpires: false,
      methods: new Set<string | null>(),
    };
    app.methods.add(group.method);
    app.resources = union(app.resources, parseList(group.resources));
    app.scopes = union(app.scopes, parseList(group.scopes));
    app.approvedAt = Math.min(app.approvedAt, group.approvedAt);
    app.lastIssuedAt = Math.max(app.lastIssuedAt, group.lastIssuedAt);
    app.expiresAt = Math.max(app.expiresAt ?? 0, group.expiresAt ?? 0);
    app.neverExpires ||= group.neverExpires === 1;
    apps.set(group.clientId, app);
  }
  return [...apps.values()]
    .map(({ neverExpires, methods, ...app }) => ({
      ...app,
      expiresAt: neverExpires ? null : app.expiresAt,
      signInMethod: methods.size === 1 ? signInMethodKind([...methods][0]) : ("unknown" as const),
    }))
    .sort((a, b) => b.lastIssuedAt - a.lastIssuedAt || a.clientId.localeCompare(b.clientId));
}

/**
 * Disconnects one app from the user's account: deletes its access and refresh tokens and the
 * consent, in one transaction, so it stops working on the next request and has to ask again.
 * Only the user's own grants are touched; another user's grants for the same client stay.
 */
export async function disconnectApp(
  db: GlobalDb,
  input: { userId: string; clientId: string },
): Promise<Result<{ clientId: string }>> {
  const [accessTokens, refreshTokens, consents] = await db.batch([
    db
      .delete(schema.oauthAccessTokens)
      .where(
        and(
          eq(schema.oauthAccessTokens.userId, input.userId),
          eq(schema.oauthAccessTokens.clientId, input.clientId),
        ),
      )
      .returning({ id: schema.oauthAccessTokens.id }),
    db
      .delete(schema.oauthRefreshTokens)
      .where(
        and(
          eq(schema.oauthRefreshTokens.userId, input.userId),
          eq(schema.oauthRefreshTokens.clientId, input.clientId),
        ),
      )
      .returning({ id: schema.oauthRefreshTokens.id }),
    db
      .delete(schema.oauthConsents)
      .where(
        and(
          eq(schema.oauthConsents.userId, input.userId),
          eq(schema.oauthConsents.clientId, input.clientId),
        ),
      )
      .returning({ id: schema.oauthConsents.id }),
  ]);
  if (accessTokens.length + refreshTokens.length + consents.length === 0) {
    return fail("not_found", "No app with that ID is connected to this account.");
  }
  return ok({ clientId: input.clientId });
}

/** The user's standing consent for one client, as the consent page reads it. */
export interface StandingConsent {
  /** The scopes it gives the client; empty when there is none. */
  scopes: string[];
  /**
   * Which decision it is, opaque: the page sends it back with its own decision, which is refused
   * when another decision (or a disconnect) came in between. Null when there is none.
   */
  revision: string | null;
}

/**
 * The user's standing consent for one client, for the consent page, which keeps its scopes on
 * when the client asks again and carries its revision back (decision 0001, addendum of
 * 2026-12-06). Only consents without a reference ID: Portifact configures none, and Better Auth
 * finds the consent the same way.
 */
export async function grantedConsentScopes(
  db: GlobalDb,
  input: { userId: string; clientId: string },
): Promise<StandingConsent> {
  const [row] = await db
    .select({
      id: schema.oauthConsents.id,
      scopes: schema.oauthConsents.scopes,
      updatedAt: schema.oauthConsents.updatedAt,
    })
    .from(schema.oauthConsents)
    .where(
      and(
        eq(schema.oauthConsents.userId, input.userId),
        eq(schema.oauthConsents.clientId, input.clientId),
        isNull(schema.oauthConsents.referenceId),
      ),
    )
    .limit(1);
  if (!row) return { scopes: [], revision: null };
  // Better Auth stores the decision's time to the second, so the scopes and the row's ID tell
  // apart two decisions within one second or a consent given again after a disconnect.
  return {
    scopes: parseList(row.scopes),
    revision: `${row.id}:${row.updatedAt?.getTime() ?? 0}:${row.scopes}`,
  };
}

/**
 * After the user decided on a client's consent, ends that user's earlier access and refresh
 * tokens for the client that hold a scope the consent no longer gives (decision 0001, addendum of
 * 2026-12-06): Better Auth refreshes a token family from its own copy of the scopes, so a
 * narrowed consent would otherwise leave the earlier family as broad as it was. Tokens the
 * consent still covers stay, so widening ends nothing. Deleted like `disconnectApp` does; the
 * restore markers of migration 0071 record them. A token whose scopes cannot be read counts as
 * beyond the consent, and no consent at all leaves none.
 */
export async function endTokensBeyondConsent(
  db: GlobalDb,
  input: { userId: string; clientId: string },
): Promise<void> {
  const beyond = (table: "oauth_access_tokens" | "oauth_refresh_tokens") =>
    sql`exists (select 1 from json_each(case when json_valid(${sql.raw(`${table}.scopes`)}) then ${sql.raw(`${table}.scopes`)} else '["(unreadable)"]' end) as held where held.value not in (select granted.value from oauth_consents as consent, json_each(case when json_valid(consent.scopes) then consent.scopes else '[]' end) as granted where consent.user_id = ${input.userId} and consent.client_id = ${input.clientId} and consent.reference_id is null))`;
  await db.batch([
    db
      .delete(schema.oauthAccessTokens)
      .where(
        and(
          eq(schema.oauthAccessTokens.userId, input.userId),
          eq(schema.oauthAccessTokens.clientId, input.clientId),
          beyond("oauth_access_tokens"),
        ),
      ),
    db
      .delete(schema.oauthRefreshTokens)
      .where(
        and(
          eq(schema.oauthRefreshTokens.userId, input.userId),
          eq(schema.oauthRefreshTokens.clientId, input.clientId),
          beyond("oauth_refresh_tokens"),
        ),
      ),
  ]);
}

/** Better Auth stores array fields as JSON text; tolerate space-separated values too. */
function parseList(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed))
      return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    // Not JSON: fall through to the space-separated form.
  }
  return value.split(" ").filter(Boolean);
}

function union(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])];
}
