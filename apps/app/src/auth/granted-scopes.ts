// Portifact's own endpoint for the consent page: the scopes the signed-in person already gave
// the client asking, so the page keeps them on (decision 0001, addendum of 2026-12-06). Only the
// session's own consent for one client, never another person's, and no other field of it.
import { regionsFromEnv } from "@portifact/db";
import { grantedConsentScopes } from "@portifact/services";
import type { Env } from "../env.ts";
import type { Auth } from "./auth.ts";
import { sessionOf } from "./credentials.ts";

export const GRANTED_SCOPES_PATH = "/granted-scopes";

export async function grantedScopes(auth: Auth, env: Env, request: Request): Promise<Response> {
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
  const scopes = await grantedConsentScopes(regionsFromEnv(env).global, {
    userId: session.user.id,
    clientId,
  });
  return Response.json({ scopes });
}
