// The operator's admin panel (decision 0030): who it answers and how its lists page. Pure; the
// Worker in apps/admin verifies the Cloudflare Access token and asks these rules.
import { ADMIN_LIMITS } from "@portifact/contracts";

/** Why the panel refused a request: logged as this enum only, answered with one body. */
export const ADMIN_REFUSALS = [
  "configuration",
  "missing",
  "malformed",
  "signature",
  "claims",
  "not_allowed",
  "keys_unavailable",
] as const;
export type AdminRefusal = (typeof ADMIN_REFUSALS)[number];

const EMAIL = /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/;

/**
 * The allowlist in `ADMIN_EMAILS`: addresses separated by commas or white space, lowercase. Any
 * entry that is not an address makes the whole list empty, so a typo fails closed instead of
 * silently allowing fewer or other people than intended.
 */
export function parseAdminEmails(value: string | undefined): string[] {
  if (typeof value !== "string") return [];
  const entries = value
    .split(/[\s,]+/)
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  if (entries.some((entry) => !EMAIL.test(entry))) return [];
  return [...new Set(entries)];
}

/** Whether a verified Access email is on the allowlist: exact, case-insensitive, nothing else. */
export function isAdminEmail(email: unknown, allowlist: readonly string[]): email is string {
  return (
    typeof email === "string" && allowlist.length > 0 && allowlist.includes(email.toLowerCase())
  );
}

const TEAM_DOMAIN = /^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.cloudflareaccess\.com$/;
const AUDIENCE = /^[0-9a-f]{64}$/;

/** The Access application the Worker trusts, from its configuration; null when it is not usable. */
export interface AccessApplication {
  /** `https://<team>.cloudflareaccess.com`: the tokens' `iss`. */
  issuer: string;
  /** The application's AUD tag, which every token's `aud` must contain. */
  audience: string;
  /** Where the team's signing keys are published. */
  certsUrl: string;
}

export function accessApplication(
  teamDomain: string | undefined,
  audience: string | undefined,
): AccessApplication | null {
  if (typeof teamDomain !== "string" || !TEAM_DOMAIN.test(teamDomain)) return null;
  if (typeof audience !== "string" || !AUDIENCE.test(audience)) return null;
  return { issuer: teamDomain, audience, certsUrl: `${teamDomain}/cdn-cgi/access/certs` };
}

/**
 * A list's position: the keys of the last row a page examined, as opaque text. The server
 * decodes it only through `decodeCursor`, which checks every key's type, so a cursor is never
 * trusted as SQL or as anything but values to compare.
 */
export type CursorKeys = readonly (string | number)[];

const toBase64Url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export function encodeCursor(keys: CursorKeys): string {
  return toBase64Url(JSON.stringify(keys));
}

/**
 * The keys of a cursor whose shape is exactly `shape` (`"s"` a string, `"n"` an integer), or null
 * for anything else: a cursor from another list, a changed format or a made-up one.
 */
export function decodeCursor(
  cursor: string | null | undefined,
  shape: readonly ("s" | "n")[],
): (string | number)[] | null {
  if (typeof cursor !== "string" || cursor.length === 0 || cursor.length > 512) return null;
  let parsed: unknown;
  try {
    const binary = atob(cursor.replace(/-/g, "+").replace(/_/g, "/"));
    parsed = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length !== shape.length) return null;
  for (const [index, kind] of shape.entries()) {
    const value: unknown = parsed[index];
    if (kind === "s" && (typeof value !== "string" || value.length > 300)) return null;
    if (kind === "n" && !Number.isSafeInteger(value)) return null;
  }
  return parsed as (string | number)[];
}

/**
 * A search as the panel uses it: trimmed and bounded, or null for none (an ID keeps its case;
 * names and addresses are compared lowercase). Only a search's kind is ever recorded, never this
 * text (it may hold an email).
 */
export function adminQuery(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const query = value.trim();
  if (query.length === 0) return null;
  return query.slice(0, ADMIN_LIMITS.queryMax);
}

/** The time before which the maintenance scan deletes admin log events. */
export function adminEventCutoff(now: number): number {
  return now - ADMIN_LIMITS.logRetentionDays * 86_400_000;
}
