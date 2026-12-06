// The person chooses what an MCP client may do on the consent page (decision 0001, addendum of
// 2026-12-06): MCP clients are asked for every MCP scope, the page posts the chosen subset, and
// the server grants exactly that subset, never a scope the client did not request, never
// `credentials:manage`. A scope left off comes back through step-up with the earlier grants kept.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { MCP_CLIENT_SCOPES, REGISTRATION_SCOPES } from "../src/auth/config.ts";
import {
  callMcp,
  consentQuery,
  decideConsent,
  exchangeCode,
  grantedScopesFor,
  openConsentPage,
  sessionUserId,
  startAuthorization,
  type TokenResponse,
} from "./flows.ts";
import {
  createHarness,
  form,
  type Harness,
  ISSUER,
  json,
  MCP_RESOURCE,
  ORIGIN,
  pkcePair,
} from "./harness.ts";
import { callTool, connect, rawCall } from "./mcp-helpers.ts";

const EVERY = MCP_CLIENT_SCOPES.join(" ");
const READ_WRITE = "artifacts:read artifacts:write offline_access";
const CLAUDE_CODE_CIMD = "https://claude.ai/oauth/claude-code-client-metadata";

/** Registers a client the way an MCP client without a metadata document does, without a scope. */
async function registerWithoutScope(h: Harness): Promise<string> {
  const response = await h.request(
    "/api/auth/oauth2/register",
    json({
      client_name: "Example MCP client",
      redirect_uris: ["http://127.0.0.1/callback"],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  );
  expect(response.status).toBe(201);
  return (await response.json<{ client_id: string }>()).client_id;
}

/** Authorizes, posts the consent page's decision with `chosen`, and returns the token response. */
async function grant(
  h: Harness,
  options: { clientId: string; cookie: string; scope: string; chosen?: string },
): Promise<{ status: number; tokens?: TokenResponse }> {
  const { verifier, challenge } = await pkcePair();
  const authorize = await startAuthorization(h, {
    clientId: options.clientId,
    cookie: options.cookie,
    scope: options.scope,
    codeChallenge: challenge,
  });
  const consent = await decideConsent(h, options.cookie, authorize, {
    accept: true,
    ...(options.chosen === undefined ? {} : { scope: options.chosen }),
  });
  if (consent.status !== 200) return { status: consent.status };
  const code = new URL((await consent.json<{ url: string }>()).url).searchParams.get("code");
  const response = await exchangeCode(h, {
    clientId: options.clientId,
    code: code ?? "",
    verifier,
  });
  expect(response.status).toBe(200);
  return { status: 200, tokens: await response.json<TokenResponse>() };
}

async function consentScopes(clientId: string, email: string): Promise<string[]> {
  const row = await env.DB.prepare(
    "select c.scopes from oauth_consents c join users u on u.id = c.user_id where c.client_id = ? and u.email = ?",
  )
    .bind(clientId, email)
    .first<{ scopes: string }>();
  return row ? (JSON.parse(row.scopes) as string[]) : [];
}

async function introspectedScope(h: Harness, token: string): Promise<string | undefined> {
  const payload = await h.auth.api.introspectBearer({
    headers: new Headers({ authorization: `Bearer ${token}` }),
  });
  return (payload as { scope?: string }).scope;
}

const grantedScopes = grantedScopesFor;

/** Refreshes a token family as the client would. */
function refresh(h: Harness, clientId: string, refreshToken: string) {
  return h.request(
    "/api/auth/oauth2/token",
    form({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: clientId,
      resource: MCP_RESOURCE,
    }),
  );
}

/** Publishes a small document through MCP; the status of the HTTP answer. */
async function publishes(h: Harness, token: string): Promise<boolean> {
  const response = await rawCall(h, token, "publish_document", {
    type: "text",
    name: "Notes",
    content: "hello",
  });
  if (response.status !== 200) return false;
  const text = await response.text();
  return !text.includes('"isError":true');
}

async function storedClientScopes(clientId: string): Promise<string[]> {
  const row = await env.DB.prepare("select scopes from oauth_clients where client_id = ?")
    .bind(clientId)
    .first<{ scopes: string }>();
  return row ? (JSON.parse(row.scopes) as string[]) : [];
}

describe("choosing scopes at consent", () => {
  it("stores every MCP scope and never credentials:manage on a client, whatever it registered for", async () => {
    // Better Auth stores the union of the registration defaults and the allowed scopes on every
    // dynamically registered client, whatever `scope` it sent: the allowed list decides, and the
    // defaults must stay inside it or they would add to it (decision 0001, addendum).
    const h = createHarness();
    const withoutScope = await registerWithoutScope(h);
    const narrow = await h.request(
      "/api/auth/oauth2/register",
      json({
        client_name: "Narrow MCP client",
        redirect_uris: ["http://127.0.0.1/callback"],
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: "artifacts:read",
      }),
    );
    expect(narrow.status).toBe(201);
    const narrowId = (await narrow.json<{ client_id: string }>()).client_id;
    for (const clientId of [withoutScope, narrowId]) {
      const stored = await storedClientScopes(clientId);
      expect(stored.sort()).toEqual([...REGISTRATION_SCOPES].sort());
      expect(stored).not.toContain("credentials:manage");
    }

    const cookie = await h.signIn("defaults@example.test");
    const { challenge } = await pkcePair();
    const everything = await startAuthorization(h, {
      clientId: withoutScope,
      cookie,
      scope: EVERY,
      codeChallenge: challenge,
    });
    expect(new URL(everything.headers.get("location") ?? "", ISSUER).pathname).toBe("/consent");

    const greedy = await startAuthorization(h, {
      clientId: withoutScope,
      cookie,
      scope: `${EVERY} credentials:manage`,
      codeChallenge: challenge,
    });
    const location = new URL(greedy.headers.get("location") ?? "", ORIGIN);
    expect(location.searchParams.get("error")).toBe("invalid_scope");
  });

  it("never lets a client with a metadata document request credentials:manage", async () => {
    const h = createHarness();
    h.clientMetadata.set(CLAUDE_CODE_CIMD, {
      client_id: CLAUDE_CODE_CIMD,
      client_name: "Claude Code",
      redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    });
    const cookie = await h.signIn("cimd-greedy@example.test");
    const { challenge } = await pkcePair();
    const authorize = await startAuthorization(h, {
      clientId: CLAUDE_CODE_CIMD,
      cookie,
      scope: "artifacts:read credentials:manage",
      codeChallenge: challenge,
    });
    const location = new URL(authorize.headers.get("location") ?? "", ORIGIN);
    expect(location.pathname).not.toBe("/consent");
    expect(location.searchParams.get("error")).toBe("invalid_scope");
  });

  it("grants exactly the chosen subset: token response, token and consent", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "subset@example.test";
    const cookie = await h.signIn(email);
    const { tokens } = await grant(h, { clientId, cookie, scope: EVERY, chosen: READ_WRITE });
    expect(tokens?.scope.split(" ").sort()).toEqual(READ_WRITE.split(" ").sort());
    expect((await introspectedScope(h, tokens?.access_token ?? ""))?.split(" ").sort()).toEqual(
      READ_WRITE.split(" ").sort(),
    );
    expect((await consentScopes(clientId, email)).sort()).toEqual(READ_WRITE.split(" ").sort());
    expect((await callMcp(h, tokens?.access_token ?? "")).status).toBe(200);
  });

  it("grants every requested scope when the decision names none, as before", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const cookie = await h.signIn("whole@example.test");
    const { tokens } = await grant(h, { clientId, cookie, scope: READ_WRITE });
    expect(tokens?.scope.split(" ").sort()).toEqual(READ_WRITE.split(" ").sort());
  });

  it("refuses a chosen scope the client did not request, credentials:manage included", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "more@example.test";
    const cookie = await h.signIn(email);
    for (const chosen of [
      "artifacts:read artifacts:delete",
      "artifacts:read credentials:manage",
      "artifacts:read not-a-scope",
    ]) {
      const result = await grant(h, { clientId, cookie, scope: READ_WRITE, chosen });
      expect(result.status, chosen).toBe(400);
    }
    expect(await consentScopes(clientId, email)).toEqual([]);
  });

  it("steps up for a scope left off and keeps the earlier grants", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "step-up@example.test";
    const cookie = await h.signIn(email);
    const first = await grant(h, { clientId, cookie, scope: EVERY, chosen: READ_WRITE });
    const narrow = first.tokens?.access_token ?? "";

    // A tool whose scope was left off answers 403 insufficient_scope naming it.
    const refused = await rawCall(h, narrow, "delete_artifact", {
      artifactId: "zzzzzzzzzz",
      confirm: "zzzzzzzzzz",
    });
    expect(refused.status).toBe(403);
    expect(refused.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
    expect(refused.headers.get("www-authenticate")).toContain('scope="artifacts:delete"');

    // The consent page learns what was already granted, to keep it on.
    const granted = await grantedScopes(h, clientId, cookie);
    expect(granted.status).toBe(200);
    expect((await granted.json<{ scopes: string[] }>()).scopes.sort()).toEqual(
      READ_WRITE.split(" ").sort(),
    );

    // The client asks again for the union; the earlier consent does not cover it, so the page shows.
    const union = `${READ_WRITE} artifacts:delete`;
    const { challenge } = await pkcePair();
    const again = await startAuthorization(h, {
      clientId,
      cookie,
      scope: union,
      codeChallenge: challenge,
    });
    expect(new URL(again.headers.get("location") ?? "", ISSUER).pathname).toBe("/consent");

    const second = await grant(h, { clientId, cookie, scope: union, chosen: union });
    expect(second.tokens?.scope.split(" ").sort()).toEqual(union.split(" ").sort());
    expect((await consentScopes(clientId, email)).sort()).toEqual(union.split(" ").sort());
    const allowed = await rawCall(h, second.tokens?.access_token ?? "", "delete_artifact", {
      artifactId: "zzzzzzzzzz",
      confirm: "zzzzzzzzzz",
    });
    expect(allowed.status).toBe(200);
  });
});

describe("granted scopes for the consent page", () => {
  it("answers only the session's own consent for the named client", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const cookie = await h.signIn("owner-of-grant@example.test");
    await grant(h, { clientId, cookie, scope: READ_WRITE });

    const other = await h.signIn("someone-else@example.test");
    const theirs = await grantedScopes(h, clientId, other);
    expect(theirs.status).toBe(200);
    expect(await theirs.json()).toEqual({ scopes: [], revision: null });

    const unknown = await grantedScopes(h, "no-such-client", cookie);
    expect(await unknown.json()).toEqual({ scopes: [], revision: null });
    expect(unknown.headers.get("cache-control")).toBe("no-store");
  });

  it("answers only same-origin fetches from the app's pages", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const cookie = await h.signIn("cross-site-grants@example.test");
    await grant(h, { clientId, cookie, scope: READ_WRITE });
    const path = `/api/auth/granted-scopes?${new URLSearchParams({ client_id: clientId })}`;
    for (const site of ["cross-site", "same-site", "none", undefined]) {
      const response = await h.request(path, {
        headers: site ? { cookie, "sec-fetch-site": site } : { cookie },
      });
      expect(response.status, String(site)).toBe(403);
      expect(JSON.stringify(await response.json())).not.toContain("artifacts:write");
    }
  });

  it("needs a session and a client_id, and only answers GET", async () => {
    const h = createHarness();
    expect((await grantedScopes(h, "any-client")).status).toBe(401);
    const cookie = await h.signIn("no-client-id@example.test");
    const missing = await h.request("/api/auth/granted-scopes", {
      headers: { cookie, "sec-fetch-site": "same-origin" },
    });
    expect(missing.status).toBe(400);
    const post = await h.request("/api/auth/granted-scopes?client_id=x", {
      method: "POST",
      headers: { cookie, origin: ORIGIN },
    });
    expect(post.status).toBe(404);
  });
});

describe("terms with every scope granted", () => {
  it("still refuses acting anew without the current terms, whatever was chosen", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "every-scope-terms@example.test";
    const cookie = await h.signIn(email);
    const { tokens } = await grant(h, { clientId, cookie, scope: EVERY, chosen: EVERY });
    expect(tokens?.scope.split(" ").sort()).toEqual([...MCP_CLIENT_SCOPES].sort());
    await env.DB.prepare("update users set terms_version = null where email = ?").bind(email).run();
    // The claim comes from the user row at each check, so the same token is refused now.
    const client = await connect(h, tokens?.access_token ?? "");
    const published = await callTool(client, "publish_document", {
      type: "text",
      name: "Notes",
      content: "hello",
    });
    expect(published.isError).toBe(true);
    expect((published.structuredContent as { error: { code: string } }).error.code).toBe(
      "terms_not_accepted",
    );
    const listed = await callTool(client, "list_artifacts", {});
    expect(listed.isError).toBeFalsy();
  });
});

describe("narrowing a consent", () => {
  it("ends the client's earlier tokens that hold a scope the new consent left off", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "narrows@example.test";
    const cookie = await h.signIn(email);
    const broad = await grant(h, { clientId, cookie, scope: EVERY, chosen: READ_WRITE });
    const old = broad.tokens as TokenResponse;
    expect(old.refresh_token).toBeTruthy();
    expect(await publishes(h, old.access_token)).toBe(true);

    // The client asks again and the person turns publishing off.
    const narrow = await grant(h, {
      clientId,
      cookie,
      scope: EVERY,
      chosen: "artifacts:read offline_access",
    });
    expect(narrow.tokens?.scope.split(" ").sort()).toEqual(["artifacts:read", "offline_access"]);
    expect((await consentScopes(clientId, email)).sort()).toEqual([
      "artifacts:read",
      "offline_access",
    ]);

    // Neither the earlier access token nor a refresh of its family can publish any more.
    expect(await publishes(h, old.access_token)).toBe(false);
    const refreshed = await refresh(h, clientId, old.refresh_token ?? "");
    expect(refreshed.status).toBe(400);
    expect((await refreshed.json<{ error: string }>()).error).toBe("invalid_grant");

    // The new grant reads, and its own refresh keeps working.
    expect((await callMcp(h, narrow.tokens?.access_token ?? "")).status).toBe(200);
    expect((await refresh(h, clientId, narrow.tokens?.refresh_token ?? "")).status).toBe(200);
  });

  it("keeps earlier tokens a widening consent still covers", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const cookie = await h.signIn("widens@example.test");
    const first = await grant(h, { clientId, cookie, scope: EVERY, chosen: READ_WRITE });
    await grant(h, { clientId, cookie, scope: EVERY, chosen: `${READ_WRITE} artifacts:delete` });
    expect(await publishes(h, first.tokens?.access_token ?? "")).toBe(true);
    expect((await refresh(h, clientId, first.tokens?.refresh_token ?? "")).status).toBe(200);
  });

  it("leaves another person's tokens for the same client alone", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const theirs = await h.signIn("other-person@example.test");
    const kept = await grant(h, { clientId, cookie: theirs, scope: EVERY, chosen: READ_WRITE });
    const mine = await h.signIn("narrowing-person@example.test");
    await grant(h, { clientId, cookie: mine, scope: EVERY, chosen: READ_WRITE });
    await grant(h, { clientId, cookie: mine, scope: EVERY, chosen: "artifacts:read" });
    expect(await publishes(h, kept.tokens?.access_token ?? "")).toBe(true);
  });
});

describe("whose decision a consent is", () => {
  it("refuses a decision for another account than the page showed", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const first = await h.signIn("shown-account@example.test");
    const { challenge } = await pkcePair();
    const authorize = await startAuthorization(h, {
      clientId,
      cookie: first,
      scope: EVERY,
      codeChallenge: challenge,
    });
    const page = await openConsentPage(h, first, authorize);

    // Another account signs in in another tab; the first tab's Allow carries the second cookie.
    const second = await h.signIn("switched-account@example.test");
    const refused = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...page, accept: true, scope: EVERY }, { cookie: second }),
    );
    expect(refused.status).toBe(403);
    expect((await refused.json<{ error: { code: string } }>()).error.code).toBe("forbidden");
    expect(await consentScopes(clientId, "switched-account@example.test")).toEqual([]);
    expect(await consentScopes(clientId, "shown-account@example.test")).toEqual([]);

    // A decision that names no account is refused too.
    const { consent_user_id: _shown, ...unnamed } = page;
    const missing = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...unnamed, accept: true }, { cookie: first }),
    );
    expect(missing.status).toBe(400);
    expect(await consentScopes(clientId, "shown-account@example.test")).toEqual([]);

    // The account the page showed decides.
    const allowed = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...page, accept: true, scope: READ_WRITE }, { cookie: first }),
    );
    expect(allowed.status).toBe(200);
    expect(page.consent_user_id).toBe(await sessionUserId(h, first));
  });

  it("refuses a page opened before a later decision for the same client", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "two-tabs@example.test";
    const cookie = await h.signIn(email);
    const { challenge } = await pkcePair();
    const open = () =>
      startAuthorization(h, { clientId, cookie, scope: EVERY, codeChallenge: challenge });
    const stale = await openConsentPage(h, cookie, await open());
    const fresh = await openConsentPage(h, cookie, await open());

    const decided = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...fresh, accept: true, scope: "artifacts:read offline_access" }, { cookie }),
    );
    expect(decided.status).toBe(200);

    const overwrite = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...stale, accept: true, scope: EVERY }, { cookie }),
    );
    expect(overwrite.status).toBe(409);
    expect((await overwrite.json<{ error: { code: string } }>()).error.code).toBe(
      "version_conflict",
    );
    expect((await consentScopes(clientId, email)).sort()).toEqual([
      "artifacts:read",
      "offline_access",
    ]);

    // A page opened after the decision decides again.
    const again = await openConsentPage(h, cookie, await open());
    const widened = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...again, accept: true, scope: READ_WRITE }, { cookie }),
    );
    expect(widened.status).toBe(200);
  });

  it("refuses a page opened before the app was disconnected", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "disconnected-tab@example.test";
    const cookie = await h.signIn(email);
    await grant(h, { clientId, cookie, scope: EVERY, chosen: READ_WRITE });
    const { challenge } = await pkcePair();
    const stale = await openConsentPage(
      h,
      cookie,
      await startAuthorization(h, { clientId, cookie, scope: EVERY, codeChallenge: challenge }),
    );
    await env.DB.prepare(
      "delete from oauth_consents where client_id = ? and user_id = (select id from users where email = ?)",
    )
      .bind(clientId, email)
      .run();
    const overwrite = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...stale, accept: true, scope: EVERY }, { cookie }),
    );
    expect(overwrite.status).toBe(409);
    expect(await consentScopes(clientId, email)).toEqual([]);
  });

  it("still lets the person deny without the page's account or grant", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const cookie = await h.signIn("denies-plainly@example.test");
    const { challenge } = await pkcePair();
    const authorize = await startAuthorization(h, {
      clientId,
      cookie,
      scope: EVERY,
      codeChallenge: challenge,
    });
    const denied = await h.request(
      "/api/auth/oauth2/consent",
      json({ accept: false, oauth_query: consentQuery(authorize) }, { cookie }),
    );
    expect(denied.status).toBe(200);
    const url = new URL((await denied.json<{ url: string }>()).url);
    expect(url.searchParams.get("error")).toBe("access_denied");
  });
});

describe("consent without the current terms", () => {
  async function withoutTerms(h: Harness, email: string) {
    await env.DB.prepare("update users set terms_version = null where email = ?").bind(email).run();
  }

  it("sends the authorization to the login page instead of the consent page", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "consent-old-terms@example.test";
    const cookie = await h.signIn(email);
    await withoutTerms(h, email);
    const { challenge } = await pkcePair();
    const authorize = await startAuthorization(h, {
      clientId,
      cookie,
      scope: EVERY,
      codeChallenge: challenge,
    });
    expect(new URL(authorize.headers.get("location") ?? "", ISSUER).pathname).toBe("/login");
  });

  it("never issues a code from an earlier consent without the current terms", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "consented-old-terms@example.test";
    const cookie = await h.signIn(email);
    await grant(h, { clientId, cookie, scope: READ_WRITE });
    await withoutTerms(h, email);
    const { challenge } = await pkcePair();
    const authorize = await startAuthorization(h, {
      clientId,
      cookie,
      scope: READ_WRITE,
      codeChallenge: challenge,
    });
    const location = new URL(authorize.headers.get("location") ?? "", ISSUER);
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("code")).toBeNull();
  });

  it("refuses the decision itself", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const email = "allow-old-terms@example.test";
    const cookie = await h.signIn(email);
    const { challenge } = await pkcePair();
    const authorize = await startAuthorization(h, {
      clientId,
      cookie,
      scope: EVERY,
      codeChallenge: challenge,
    });
    const page = await openConsentPage(h, cookie, authorize);
    await withoutTerms(h, email);
    const refused = await h.request(
      "/api/auth/oauth2/consent",
      json({ ...page, accept: true, scope: READ_WRITE }, { cookie }),
    );
    expect(refused.status).toBe(403);
    expect((await refused.json<{ error: { code: string } }>()).error.code).toBe(
      "terms_not_accepted",
    );
    expect(await consentScopes(clientId, email)).toEqual([]);
  });
});
