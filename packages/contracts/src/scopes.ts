// Kept free of imports so the auth pages can use it without bundling the schemas
// (`@portifact/contracts/scopes`). `OAuthScope` in core.ts is built from this list.

/**
 * The product scopes for API and MCP tokens (plan section 5): every scope an MCP tool can use.
 * `credentials:manage` (decision 0003) and `offline_access` are not product scopes.
 */
export const PRODUCT_SCOPES = [
  "artifacts:read",
  "artifacts:write",
  "artifacts:share",
  "artifacts:delete",
  "annotations:read",
  "annotations:write",
  "annotations:moderate",
  /** Artifact data (decision 0026): describe, read, query, count and export an artifact's documents. */
  "data:read",
  /** Artifact data: declare collections and create, replace and delete documents. */
  "data:write",
] as const;

export type ProductScope = (typeof PRODUCT_SCOPES)[number];

/** The OAuth scope that asks for a refresh token. */
export const OFFLINE_ACCESS_SCOPE = "offline_access";

/**
 * The scope every token for Portifact needs: without it a client can list nothing and call no
 * tool. The consent page keeps it on when it is requested (decision 0001, addendum of 2026-12-06).
 */
export const REQUIRED_SCOPE: ProductScope = "artifacts:read";

/**
 * What the consent page turns on by default when a client asks for every product scope: reading
 * and publishing. Deleting, widening access, comments and data stay off until the person turns
 * them on, now or when the agent asks again (decision 0001, addendum of 2026-12-06).
 */
export const CONSENT_DEFAULT_SCOPES: readonly ProductScope[] = [
  "artifacts:read",
  "artifacts:write",
];
