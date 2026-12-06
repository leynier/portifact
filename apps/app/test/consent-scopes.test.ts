// The person chooses what an MCP client may do on the consent page (decision 0001, addendum of
// 2026-12-06): MCP clients are asked for every MCP scope, the page posts the chosen subset, and
// the server grants exactly that subset, never a scope the client did not request, never
// `credentials:manage`. A scope left off comes back through step-up with the earlier grants kept.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { MCP_CLIENT_SCOPES } from "../src/auth/config.ts";
import {
  callMcp,
  consentQuery,
  exchangeCode,
  startAuthorization,
  type TokenResponse,
} from "./flows.ts";
import { createHarness, type Harness, ISSUER, json, ORIGIN, pkcePair } from "./harness.ts";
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
  const decision: Record<string, unknown> = { accept: true, oauth_query: consentQuery(authorize) };
  if (options.chosen !== undefined) decision.scope = options.chosen;
  const consent = await h.request(
    "/api/auth/oauth2/consent",
    json(decision, { cookie: options.cookie }),
  );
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

function grantedScopes(h: Harness, clientId: string, cookie?: string) {
  return h.request(`/api/auth/granted-scopes?${new URLSearchParams({ client_id: clientId })}`, {
    headers: cookie ? { cookie } : {},
  });
}

describe("choosing scopes at consent", () => {
  it("lets a client registered without a scope ask for every MCP scope, never credentials:manage", async () => {
    const h = createHarness();
    const clientId = await registerWithoutScope(h);
    const cookie = await h.signIn("defaults@example.test");
    const { challenge } = await pkcePair();
    const everything = await startAuthorization(h, {
      clientId,
      cookie,
      scope: EVERY,
      codeChallenge: challenge,
    });
    expect(new URL(everything.headers.get("location") ?? "", ISSUER).pathname).toBe("/consent");

    const greedy = await startAuthorization(h, {
      clientId,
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
    expect(await theirs.json()).toEqual({ scopes: [] });

    const unknown = await grantedScopes(h, "no-such-client", cookie);
    expect(await unknown.json()).toEqual({ scopes: [] });
    expect(unknown.headers.get("cache-control")).toBe("no-store");
  });

  it("needs a session and a client_id, and only answers GET", async () => {
    const h = createHarness();
    expect((await grantedScopes(h, "any-client")).status).toBe(401);
    const cookie = await h.signIn("no-client-id@example.test");
    const missing = await h.request("/api/auth/granted-scopes", { headers: { cookie } });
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
