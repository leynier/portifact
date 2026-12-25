// Kept free of imports so the auth pages can use it without bundling the schemas
// (`@portifact/contracts/terms-version`).

/**
 * Version of the Terms of Service, Privacy Policy, Acceptable Use Policy and Data Processing
 * Addendum, as their effective date: the day they are released. This is the only place to change
 * it. The build writes it, and the date in words, into the four pages
 * (`apps/web/src/terms-version.ts`), the login page sends it, and accounts store the version they
 * accepted. Changing it asks every account to accept again at its next sign-in.
 */
export const TERMS_VERSION = "2026-12-25";

/** Error code when a sign-in or a session needs the current terms to be accepted first. */
export const TERMS_NOT_ACCEPTED = "terms_not_accepted";
