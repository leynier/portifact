// Portifact's checks on the consent page's decision (`POST /oauth2/consent`) before Better Auth
// applies it, and the clean-up after it (decision 0001, addendum of 2026-12-06):
//
// - An account that has not accepted the current terms cannot allow a client: its session counts
//   as none except for leaving (docs/legal.md), and denying is leaving.
// - The decision names the account the page showed and the client's grant as the page read it.
//   Better Auth applies a decision to whatever session the cookie holds and accepts a signed
//   request until it expires, so without these a tab opened for one account would decide for
//   another signed in later, and a stale tab would overwrite a later decision.
// - Once applied, the client's earlier tokens that hold a scope the consent no longer gives end:
//   Better Auth refreshes a token family from its own copy of the scopes.
import { TERMS_NOT_ACCEPTED } from "@portifact/contracts";
import { regionsFromEnv } from "@portifact/db";
import { needsTermsAcceptance } from "@portifact/domain";
import { endTokensBeyondConsent, grantedConsentScopes } from "@portifact/services";
import type { Env } from "../env.ts";
import type { Auth } from "./auth.ts";
import { sessionOf } from "./credentials.ts";

/** The account the consent page showed (its user ID), sent with the decision. */
export const CONSENT_USER_FIELD = "consent_user_id";
/** The client's grant as the consent page read it (`revision`, or null), sent with it. */
export const CONSENT_REVISION_FIELD = "consent_revision";

export type ConsentDecisionCheck =
  | { kind: "refused"; response: Response }
  /** Allowing, by this user for this client: clean up after Better Auth applied it. */
  | { kind: "allowing"; userId: string; clientId: string }
  /** A denial, or a request Better Auth refuses on its own (no session, no signed request). */
  | { kind: "unchecked" };

export async function checkConsentDecision(
  auth: Auth,
  env: Env,
  request: Request,
  body: Record<string, unknown>,
): Promise<ConsentDecisionCheck> {
  if (body.accept !== true) return { kind: "unchecked" };
  const session = await sessionOf(auth, env, request.headers);
  if (!session) return { kind: "unchecked" };
  if (needsTermsAcceptance(session.user.termsVersion)) {
    return refused(
      403,
      TERMS_NOT_ACCEPTED,
      "Accept the current terms before you allow an app to use your account.",
    );
  }
  const shownUser = body[CONSENT_USER_FIELD];
  const revision = body[CONSENT_REVISION_FIELD];
  if (typeof shownUser !== "string" || !(typeof revision === "string" || revision === null)) {
    return refused(400, "invalid_input", "Reload this page and decide again.");
  }
  if (shownUser !== session.user.id) {
    return refused(
      403,
      "forbidden",
      "This page was opened for another account. Reload it to decide as the account signed in now.",
    );
  }
  const clientId = clientOf(body.oauth_query);
  if (!clientId) return { kind: "unchecked" };
  const standing = await grantedConsentScopes(regionsFromEnv(env).global, {
    userId: session.user.id,
    clientId,
  });
  if (standing.revision !== revision) {
    return refused(
      409,
      "version_conflict",
      "You decided for this app after this page opened. Start again from the app.",
    );
  }
  return { kind: "allowing", userId: session.user.id, clientId };
}

/** After Better Auth applied an allowing decision: end tokens beyond the consent it stored. */
export async function afterConsentDecision(
  env: Env,
  check: ConsentDecisionCheck,
  response: Response,
): Promise<void> {
  if (check.kind !== "allowing" || response.status !== 200) return;
  await endTokensBeyondConsent(regionsFromEnv(env).global, {
    userId: check.userId,
    clientId: check.clientId,
  });
}

function clientOf(oauthQuery: unknown): string | undefined {
  if (typeof oauthQuery !== "string") return undefined;
  return new URLSearchParams(oauthQuery).get("client_id") ?? undefined;
}

function refused(status: number, code: string, message: string): ConsentDecisionCheck {
  return { kind: "refused", response: Response.json({ error: { code, message } }, { status }) };
}
