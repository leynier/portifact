// Plain-language descriptions of what each OAuth scope allows, for the consent and device
// pages, in the page's language, and the choices the consent page offers. Unknown scopes are
// shown by name, never hidden.
import {
  CONSENT_DEFAULT_SCOPES,
  PRODUCT_SCOPES,
  type ProductScope,
  REQUIRED_SCOPE,
} from "@portifact/contracts/scopes";
import { en } from "./i18n/en.ts";
import { messages } from "./messages.ts";

export const DESCRIBED_SCOPES = Object.keys(en.scopes);

/** One line per requested scope, in the order requested, without duplicates. */
export function describeScopes(scope: string): string[] {
  return requestedScopes(scope).map(describeScope);
}

function describeScope(name: string): string {
  const descriptions: Readonly<Record<string, string>> = messages.scopes;
  return Object.hasOwn(descriptions, name)
    ? (descriptions[name] as string)
    : messages.unknownScope(name);
}

function requestedScopes(scope: string): string[] {
  return [...new Set(scope.split(" ").filter(Boolean))];
}

/** A readable name for a resource indicator. */
export function describeResource(resource: string, origin: string): string {
  if (resource === `${origin}/api/v1`) return "Portifact API";
  if (resource === `${origin}/mcp`) return "Portifact MCP";
  return resource;
}

export type ScopeGroupKey = keyof typeof en.scopeGroups;

/** How the consent page groups the product scopes; every product scope is in exactly one. */
export const SCOPE_GROUPS: readonly { key: ScopeGroupKey; scopes: readonly ProductScope[] }[] = [
  {
    key: "artifacts",
    scopes: ["artifacts:read", "artifacts:write", "artifacts:delete", "artifacts:share"],
  },
  { key: "comments", scopes: ["annotations:read", "annotations:write", "annotations:moderate"] },
  { key: "data", scopes: ["data:read", "data:write"] },
];

export interface ScopeChoice {
  scope: ProductScope;
  label: string;
  /** On when the page opens. */
  checked: boolean;
  /** The required scope: always on, never turned off. */
  locked: boolean;
}

export interface ConsentChoices {
  /** The groups with at least one requested product scope, in the page's order. */
  groups: { key: ScopeGroupKey; legend: string; choices: ScopeChoice[] }[];
  /** Requested scopes that are not a choice (a refresh token, an unknown one), described. */
  included: { scope: string; label: string }[];
}

const isProductScope = (scope: string): scope is ProductScope =>
  (PRODUCT_SCOPES as readonly string[]).includes(scope);

/**
 * The choices for a request (decision 0001, addendum of 2026-12-06). A scope the person already
 * gave this client stays on. A request for every product scope (what MCP clients ask for from
 * the challenge) opens with only the defaults on, reading and publishing; a narrower request,
 * a step-up for a scope a tool needs or a client asking for specific scopes, opens with each
 * requested scope on. The required scope is always on and locked.
 */
export function consentChoices(scope: string, granted: readonly string[]): ConsentChoices {
  const requested = requestedScopes(scope);
  const asksForEverything = PRODUCT_SCOPES.every((name) => requested.includes(name));
  const opensOn = (name: ProductScope) =>
    granted.includes(name) || !asksForEverything || CONSENT_DEFAULT_SCOPES.includes(name);
  const groups = SCOPE_GROUPS.map(({ key, scopes }) => ({
    key,
    legend: messages.scopeGroups[key],
    choices: scopes
      .filter((name) => requested.includes(name))
      .map((name) => {
        const locked = name === REQUIRED_SCOPE;
        return {
          scope: name,
          label: describeScope(name),
          checked: locked || opensOn(name),
          locked,
        };
      }),
  })).filter((group) => group.choices.length > 0);
  const included = requested
    .filter((name) => !isProductScope(name))
    .map((name) => ({ scope: name, label: describeScope(name) }));
  return { groups, included };
}

/**
 * The scope to post: the requested scopes in their order, each product scope only when chosen,
 * the others always. Never a scope that was not requested, which Better Auth refuses anyway.
 */
export function chosenScope(scope: string, chosen: ReadonlySet<string>): string {
  return requestedScopes(scope)
    .filter((name) => !isProductScope(name) || chosen.has(name))
    .join(" ");
}

/** Whether a choice leaves the client at least one product scope, when it asked for any. */
export function choosesSomething(scope: string, chosen: ReadonlySet<string>): boolean {
  const asked = requestedScopes(scope).filter(isProductScope);
  return asked.length === 0 || asked.some((name) => chosen.has(name));
}
