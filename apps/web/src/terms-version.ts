// The version and effective date of the legal pages, written in their HTML as `{{TERMS_VERSION}}`
// and `{{TERMS_DATE}}` and filled in when the pages are built or served by Vite, so the date of a
// release is set in one place: `TERMS_VERSION` (packages/contracts/src/terms-version.ts).
import type { Plugin } from "vite";
// A relative import, so Vite bundles the TypeScript source into the config.
import { TERMS_VERSION } from "../../../packages/contracts/src/terms-version.ts";

/** The effective date in words, as the pages write dates: `December 6, 2026`. */
export const TERMS_DATE = new Date(`${TERMS_VERSION}T00:00:00Z`).toLocaleDateString("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

/** A page's HTML with the version and date of the terms filled in. */
export function fillTermsVersion(html: string): string {
  return html
    .replaceAll("{{TERMS_VERSION}}", TERMS_VERSION)
    .replaceAll("{{TERMS_DATE}}", TERMS_DATE);
}

/** Fills the pages before anything else reads them (`sitePages` renders them per language). */
export function termsVersion(): Plugin {
  return {
    name: "portifact-terms-version",
    transformIndexHtml: { order: "pre", handler: fillTermsVersion },
  };
}
