// Portifact's own endpoint for the consent page: the scopes the signed-in person already gave
// the client asking, so the page keeps them on, and which decision that is, which the page sends
// back (consent-decision.ts; decision 0001, addendum of 2026-12-06). Only the session's own
// consent for one client, never another person's, and no other field of it.
import { regionsFromEnv } from "@portifact/db";
import { grantedConsentScopes } from "@portifact/services";
import { fromAppOrigin } from "../api/access.ts";
import type { Env } from "../env.ts";
import type { Auth } from "./auth.ts";
import { sessionOf } from "./credentials.ts";

export const GRANTED_SCOPES_PATH = "/granted-scopes";

export async function grantedScopes(auth: Auth, env: Env, request: Request): Promise<Response> {
  // Like every session endpoint: only the app's own pages, never a top-level navigation from
  // another site that carries the Lax session cookie.
  if (!fromAppOrigin(request, new URL(env.APP_ORIGIN).origin)) {
    return Response.json(
      { error: { code: "forbidden", message: "Cross-origin request refused." } },
      { status: 403 },
    );
  }
  const clientId = new URL(request.url).searchParams.get("client_id");
  if (!clientId) {
    return Response.json(
      { error: { code: "invalid_input", message: "client_id is required." } },
      { status: 400 },
    );
  }
  const session = await sessionOf(auth, env, request.headers);
  if (!session) {
    return Response.json(
      { error: { code: "unauthenticated", message: "Sign in first." } },
      { status: 401 },
    );
  }
  const { scopes, revision } = await grantedConsentScopes(regionsFromEnv(env).global, {
    userId: session.user.id,
    clientId,
  });
  return Response.json({ scopes, revision });
}
