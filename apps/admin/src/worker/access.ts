// The Cloudflare Access check of the admin panel (decision 0030), on every request, assets
// included: the `Cf-Access-Jwt-Assertion` header Access adds once someone signed in must be an
// RS256 token signed by one of the team's keys, issued by exactly the team domain, for an
// audience that contains the application's AUD tag, unexpired, and naming an email on the
// allowlist. Access in front is the first wall; this is the second, so a request that reached
// the Worker any other way (a misconfigured route, a bypass) gets nothing. No Portifact session
// cookie or bearer token means anything here. The keys are fetched only from the team's fixed
// URL through the bounded fetcher, cached per isolate, at most once a minute per isolate whether
// it worked or not, with one fetch shared by concurrent requests. Never logs a token or a claim.
import {
  type AccessApplication,
  type AdminRefusal,
  accessApplication,
  isAdminEmail,
  parseAdminEmails,
} from "@portifact/domain";
import { fetchSsoJson, type SsoFetch } from "@portifact/services";
import {
  createLocalJWKSet,
  decodeProtectedHeader,
  type JSONWebKeySet,
  errors as joseErrors,
  jwtVerify,
} from "jose";
import type { Env } from "./env.ts";

/** The header Cloudflare Access puts the signed-in person's token in. */
export const ACCESS_HEADER = "Cf-Access-Jwt-Assertion";

export const ACCESS_KEYS = {
  /**
   * A key set younger than this is used without asking again. Once it is older nothing verifies
   * until a fetch works again: an old set never outlives a failed refresh.
   */
  cacheMs: 60 * 60_000,
  /** At most one fetch per isolate in this time, whether the last one worked or not. */
  refetchMs: 60_000,
  /** Seconds of clock difference tolerated on `exp`, `nbf` and `iat`. */
  clockSkewSeconds: 60,
} as const;

let cached: { at: number; url: string; keys: JSONWebKeySet } | null = null;
let attemptedAt: number | null = null;
let inflight: Promise<void> | null = null;
let fetches = 0;

/** Forgets the isolate's key set; tests use it between cases. */
export function clearAccessKeyCache(): void {
  cached = null;
  attemptedAt = null;
  inflight = null;
  fetches = 0;
}

/** How many times this isolate fetched the team's keys; tests check the cache and its limit. */
export function accessKeyFetches(): number {
  return fetches;
}

function isKeySet(value: unknown): value is JSONWebKeySet {
  return (
    typeof value === "object" && value !== null && Array.isArray((value as { keys?: unknown }).keys)
  );
}

async function refresh(fetch: SsoFetch, url: string, now: number): Promise<void> {
  if (inflight) return inflight;
  if (attemptedAt !== null && now - attemptedAt < ACCESS_KEYS.refetchMs) return;
  attemptedAt = now;
  fetches += 1;
  inflight = (async () => {
    const fetched = await fetchSsoJson(fetch, url);
    if (!fetched.ok || !isKeySet(fetched.value)) return;
    // Only RSA signing keys: nothing else can verify a token here.
    cached = {
      at: now,
      url,
      keys: {
        keys: fetched.value.keys.filter(
          (key) =>
            key.kty === "RSA" &&
            (key.alg === undefined || key.alg === "RS256") &&
            key.use !== "enc",
        ),
      },
    };
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

async function keySet(
  fetch: SsoFetch,
  url: string,
  now: number,
  fresh: boolean,
): Promise<JSONWebKeySet | null> {
  const usable = cached?.url === url ? cached : null;
  if (!fresh && usable && now - usable.at < ACCESS_KEYS.cacheMs) return usable.keys;
  await refresh(fetch, url, now);
  const after = cached?.url === url ? cached : null;
  if (after && now - after.at < ACCESS_KEYS.cacheMs) return after.keys;
  return null;
}

/**
 * A verified operator: the Access email and when Access issued the token (its `iat`, in
 * milliseconds), which decides whether the sign-in is recent enough to act.
 */
export type AccessVerdict =
  | { ok: true; email: string; issuedAt: number }
  | { ok: false; reason: AdminRefusal };

/**
 * Whether the request carries a valid Access token for the configured application and an allowed
 * email. Every failure is a reason for the log only; the Worker answers one refusal.
 */
export async function verifyAccess(
  request: Request,
  env: Pick<Env, "ACCESS_TEAM_DOMAIN" | "ACCESS_AUD" | "ADMIN_EMAILS">,
  fetch: SsoFetch,
  now: number,
): Promise<AccessVerdict> {
  const app = accessApplication(env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD);
  const allowlist = parseAdminEmails(env.ADMIN_EMAILS);
  // Fail closed: without the application or anyone allowed, nobody is let in.
  if (!app || allowlist.length === 0) return { ok: false, reason: "configuration" };
  const token = request.headers.get(ACCESS_HEADER);
  if (!token) return { ok: false, reason: "missing" };
  return verifyToken(token, app, allowlist, fetch, now);
}

async function verifyToken(
  token: string,
  app: AccessApplication,
  allowlist: readonly string[],
  fetch: SsoFetch,
  now: number,
): Promise<AccessVerdict> {
  let header: ReturnType<typeof decodeProtectedHeader>;
  try {
    header = decodeProtectedHeader(token);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length === 0) {
    return { ok: false, reason: "signature" };
  }
  const attempt = async (fresh: boolean) => {
    const keys = await keySet(fetch, app.certsUrl, now, fresh);
    if (!keys) return "unavailable" as const;
    const { payload } = await jwtVerify(token, createLocalJWKSet(keys), {
      issuer: app.issuer,
      // jose accepts the token when its `aud` (a string or a list) contains this one.
      audience: app.audience,
      algorithms: ["RS256"],
      clockTolerance: ACCESS_KEYS.clockSkewSeconds,
      currentDate: new Date(now),
      requiredClaims: ["exp", "iat"],
    });
    return payload;
  };
  let payload: Awaited<ReturnType<typeof attempt>>;
  try {
    payload = await attempt(false);
  } catch (error) {
    if (!(error instanceof joseErrors.JWKSNoMatchingKey)) {
      return { ok: false, reason: refusalOf(error) };
    }
    // A `kid` the cached set lacks may follow a rotation, or be made up: the set is fetched
    // again only as often as `refresh` allows.
    try {
      payload = await attempt(true);
    } catch (again) {
      return { ok: false, reason: refusalOf(again) };
    }
  }
  if (payload === "unavailable") return { ok: false, reason: "keys_unavailable" };
  // jose checks `iat` is a number but lets one in the future through: a token issued later than
  // the clock allows is refused like any other bad claim.
  if (
    typeof payload.iat !== "number" ||
    payload.iat > Math.floor(now / 1000) + ACCESS_KEYS.clockSkewSeconds
  ) {
    return { ok: false, reason: "claims" };
  }
  return isAdminEmail(payload.email, allowlist)
    ? { ok: true, email: payload.email.toLowerCase(), issuedAt: payload.iat * 1000 }
    : { ok: false, reason: "not_allowed" };
}

function refusalOf(error: unknown): AdminRefusal {
  if (
    error instanceof joseErrors.JWTClaimValidationFailed ||
    error instanceof joseErrors.JWTExpired
  ) {
    return "claims";
  }
  return "signature";
}
