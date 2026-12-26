// Rate limits on the endpoints that cost money or storage: sending sign-in codes, registering
// clients, starting device authorizations and entering protected artifacts. Counters live in D1, so every
// isolate sees the same count.

import { OTP_LIMITS } from "@portifact/contracts";
import { hitRateLimit, pruneRateLimits } from "@portifact/db";
import { keyedHash } from "@portifact/services";

export interface Limit {
  max: number;
  windowSeconds: number;
}

export type LimitDecision = { ok: true } | { ok: false; retryAfterSeconds: number };

/** Per-IP limits on unauthenticated endpoints that create rows. */
export const ENDPOINT_LIMITS: Record<string, Limit> = {
  "/oauth2/register": { max: 20, windowSeconds: 3_600 },
  "/device/code": { max: 30, windowSeconds: 3_600 },
  // Guessing codes: each code allows three attempts; this caps fresh attempts per IP.
  "/sign-in/email-otp": { max: 30, windowSeconds: 600 },
  // Signs an acceptance cookie or writes the account's acceptance.
  "/accept-terms": { max: 30, windowSeconds: 600 },
  // Each request costs a siteverify call and signs a human check cookie.
  "/verify-human": { max: 30, windowSeconds: 600 },
};

/**
 * Per-account limit on entries to protected artifacts (`/read/<id>`): each one that passes the
 * access check stores a handoff code.
 */
export const READ_ENTRY_LIMIT: Limit = { max: 60, windowSeconds: 600 };

/**
 * Limit on review codes (`POST /api/v1/artifacts/:id/review` and `/review/tab`) per account and
 * artifact: the viewer asks for one per page load and when a review session ends. Any site can
 * make a signed-in browser reload the viewer of one artifact, so the budget is per artifact and
 * spending it never locks the account out of the others; stored codes are bounded separately
 * (`REVIEW_SESSION.openCodesPerUser`).
 */
export const REVIEW_START_LIMIT: Limit = { max: 60, windowSeconds: 600 };

/**
 * Per-IP limit on the viewer's lookup (`GET /api/v1/artifacts/:id/viewer`), which answers
 * without a session: one per viewer load, so a reader opening many links stays far below it.
 */
export const VIEWER_LOOKUP_LIMIT: Limit = { max: 300, windowSeconds: 600 };

/**
 * Limits on joining the live review (`GET /api/v1/artifacts/:id/viewer/live`), which every open
 * viewer does again each minute. People behind one office address share it, so a signed-in person
 * is counted by account and only an anonymous visitor by address. `session` bounds, by address,
 * the joins whose session is read at all: it is counted before that read, for any request with a
 * session cookie, so sending one never makes the database work without a limit.
 */
export const LIVE_JOIN_LIMITS = {
  anonymous: { max: 300, windowSeconds: 600 },
  user: { max: 300, windowSeconds: 600 },
  session: { max: 3_000, windowSeconds: 600 },
} as const satisfies Record<string, Limit>;

/**
 * Checks the limits in order and stops at the first one exceeded, so a refused request does
 * not use up a later, wider budget.
 */
export async function checkLimits(
  d1: D1Database,
  checks: readonly { key: string; limit: Limit }[],
  now: number,
): Promise<LimitDecision> {
  for (const { key, limit } of checks) {
    const hit = await hitRateLimit(d1, key, limit.windowSeconds * 1000, now);
    if (hit.count > limit.max) {
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((hit.resetAt - now) / 1000)) };
    }
  }
  return { ok: true };
}

/**
 * The checks for sending a sign-in code: per IP, cooldown and hourly limit per email, global.
 * The IP comes first, so requests refused for their IP do not use up the address's or the
 * service's budget.
 */
export async function otpSendChecks(
  email: string,
  ip: string,
  secret: string,
): Promise<{ key: string; limit: Limit }[]> {
  // Keys hold a keyed hash, not the address, so the table never stores emails.
  const emailKey = await keyedHash(secret, email);
  return [
    { key: `otp:ip:${ip}`, limit: OTP_LIMITS.perIp },
    { key: `otp:cooldown:${emailKey}`, limit: OTP_LIMITS.perEmailCooldown },
    { key: `otp:email:${emailKey}`, limit: OTP_LIMITS.perEmail },
    { key: GLOBAL_OTP_KEY, limit: OTP_LIMITS.global },
  ];
}

export const GLOBAL_OTP_KEY = "otp:global";

/**
 * The checks for sending an account deletion code (docs/legal.md, "Leaving without accepting"):
 * the sign-in code's limits, per IP, per account (an account has one address) and the same global
 * budget, so the two kinds of code share one daily allowance. Keys hold the account's ID, never
 * its address.
 */
export function deletionCodeSendChecks(
  userId: string,
  ip: string,
): { key: string; limit: Limit }[] {
  return [
    { key: `delete-code:ip:${ip}`, limit: OTP_LIMITS.perIp },
    { key: `delete-code:cooldown:${userId}`, limit: OTP_LIMITS.perEmailCooldown },
    { key: `delete-code:user:${userId}`, limit: OTP_LIMITS.perEmail },
    { key: GLOBAL_OTP_KEY, limit: OTP_LIMITS.global },
  ];
}

/** Attempts at a deletion code per IP: the sign-in code's guessing limit. */
export function deletionCodeAttemptChecks(ip: string): { key: string; limit: Limit }[] {
  return [
    { key: `delete-code-attempt:ip:${ip}`, limit: ENDPOINT_LIMITS["/sign-in/email-otp"] as Limit },
  ];
}

/** Removes counters older than the longest window. */
export function pruneOldCounters(d1: D1Database, now: number): Promise<number> {
  return pruneRateLimits(d1, now - 2 * OTP_LIMITS.global.windowSeconds * 1000);
}
