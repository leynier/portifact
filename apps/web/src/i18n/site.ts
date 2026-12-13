// The static pages of portifact.com in every language. The English pages are the single source:
// the build (site-build.ts) renders each one once per language from them, English at its own
// path and every other language under a prefix (`/es/`, `/es/terms`). Legal pages keep their
// English text in every language (docs/legal.md): only the chrome around it is translated.
import {
  DEFAULT_LOCALE,
  LOCALE_CODES,
  type LocaleCode,
  localeInfo,
} from "@portifact/contracts/locales";
import { PLAN_LABELS, PLAN_NAMES, PLANS, type PlanName } from "@portifact/contracts/plans";
import { languageLinksHtml } from "@portifact/ui/language-links";
import { planCardHtml, planTableHtml } from "@portifact/ui/plans";
import {
  fill,
  formatPlanLimit,
  formatPlanPrice,
  PLAN_LIMIT_ROWS,
  type PlanLimitRow,
  planComparison,
  planRequest,
  planSummary,
} from "../plans/format.ts";
import { PLAN_TEXT } from "../plans/i18n/catalogs.ts";
import { localizeDocument, stripMarkers } from "./markers.ts";
import { LOCALE_PARAM } from "./preference.ts";
import { SITE_CATALOGS } from "./site/catalogs.ts";
import type { SiteCatalog } from "./site/types.ts";

export const SITE_ORIGIN = "https://portifact.com";

export interface SitePage {
  /** The HTML entry Vite builds. */
  file: string;
  /** Its path in English. */
  path: string;
  /** `translated` pages are translated whole; `legal` pages only around the English text. */
  kind: "translated" | "legal";
}

export const SITE_PAGES: readonly SitePage[] = [
  { file: "connect.html", path: "/connect", kind: "translated" },
  { file: "explore.html", path: "/explore", kind: "translated" },
  { file: "index.html", path: "/", kind: "translated" },
  { file: "mcp-compatibility.html", path: "/mcp-compatibility", kind: "translated" },
  { file: "terms.html", path: "/terms", kind: "legal" },
  { file: "privacy.html", path: "/privacy", kind: "legal" },
  { file: "acceptable-use.html", path: "/acceptable-use", kind: "legal" },
  { file: "dpa.html", path: "/dpa", kind: "legal" },
];

/** The URL prefix of a language: none for English, `/es` for Spanish. */
export function localePrefix(locale: LocaleCode): string {
  return locale === DEFAULT_LOCALE ? "" : `/${locale.toLowerCase()}`;
}

/** A site path in a language: `/` is `/es/`, `/terms#x` is `/es/terms#x`. */
export function sitePath(path: string, locale: LocaleCode): string {
  return `${localePrefix(locale)}${path}`;
}

/** The built file of a page in a language: `es/index.html`, `es/terms.html`. */
export function localizedFile(page: SitePage, locale: LocaleCode): string {
  const prefix = localePrefix(locale);
  return prefix ? `${prefix.slice(1)}/${page.file}` : page.file;
}

function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
}

const pagePaths = new Set(SITE_PAGES.map((page) => page.path));

/** The app's origin: links to it ask for the page's language with `?lang=`. */
export const APP_ORIGIN = "https://app.portifact.com";

/**
 * A link of a translated page to another page of the site keeps the reader's language, and a
 * link to the app asks it for the same language (the app keeps it as the reader's choice).
 */
function localizedHref(href: string, locale: LocaleCode): string | undefined {
  if (href === APP_ORIGIN || href.startsWith(`${APP_ORIGIN}/`)) {
    const url = new URL(href);
    url.searchParams.set(LOCALE_PARAM, locale);
    return url.toString();
  }
  const match = /^([^?#]*)([?#].*)?$/.exec(href);
  const path = match?.[1] ?? "";
  if (!pagePaths.has(path)) return undefined;
  return sitePath(path, locale) + (match?.[2] ?? "");
}

function setLink(head: HTMLHeadElement, rel: string, href: string, hreflang?: string): void {
  const link = head.ownerDocument.createElement("link");
  link.setAttribute("rel", rel);
  if (hreflang) link.setAttribute("hreflang", hreflang);
  link.setAttribute("href", href);
  head.append(link);
}

function renderHead(document: Document, page: SitePage, locale: LocaleCode): void {
  const head = document.head;
  for (const old of head.querySelectorAll(
    'link[rel="canonical"], link[rel="alternate"][hreflang]',
  )) {
    old.remove();
  }
  const own = `${SITE_ORIGIN}${sitePath(page.path, locale)}`;
  // A legal page in another language shows the English text, so the English page is the one
  // to index; translated pages point at each other.
  setLink(head, "canonical", page.kind === "legal" ? `${SITE_ORIGIN}${page.path}` : own);
  if (page.kind === "translated") {
    for (const code of LOCALE_CODES) {
      setLink(head, "alternate", `${SITE_ORIGIN}${sitePath(page.path, code)}`, code);
    }
    setLink(head, "alternate", `${SITE_ORIGIN}${page.path}`, "x-default");
  }
}

/** The image social previews show for every page: a monochrome view of the viewer, 1200×630. */
export const SOCIAL_IMAGE = {
  url: `${SITE_ORIGIN}/og-image.png`,
  width: 1200,
  height: 630,
} as const;

/** The product's name, the same in every language. */
const SITE_NAME = "Portifact";

/** Sets a `<meta>` of the head, creating it when the page has none. */
function setMeta(
  head: HTMLHeadElement,
  attribute: "name" | "property",
  key: string,
  value: string,
): void {
  let meta = head.querySelector(`meta[${attribute}="${key}"]`);
  if (!meta) {
    meta = head.ownerDocument.createElement("meta");
    meta.setAttribute(attribute, key);
    head.append(meta);
  }
  meta.setAttribute("content", value);
}

/**
 * The Open Graph and Twitter tags of a page, after its text is translated: its own address and
 * language, the shared image, and the title and description the page already has unless it
 * gives social previews their own.
 */
function renderSocial(
  document: Document,
  page: SitePage,
  locale: LocaleCode,
  chrome: SiteCatalog["chrome"],
): void {
  const head = document.head;
  const has = (key: string) => head.querySelector(`meta[property="${key}"]`) !== null;
  const description = head.querySelector('meta[name="description"]')?.getAttribute("content") ?? "";
  if (!has("og:title")) setMeta(head, "property", "og:title", document.title);
  if (!has("og:description") && description) {
    setMeta(head, "property", "og:description", description);
  }
  setMeta(head, "property", "og:type", "website");
  setMeta(head, "property", "og:site_name", SITE_NAME);
  setMeta(head, "property", "og:url", `${SITE_ORIGIN}${sitePath(page.path, locale)}`);
  setMeta(head, "property", "og:locale", locale.replace("-", "_"));
  setMeta(head, "property", "og:image", SOCIAL_IMAGE.url);
  setMeta(head, "property", "og:image:width", String(SOCIAL_IMAGE.width));
  setMeta(head, "property", "og:image:height", String(SOCIAL_IMAGE.height));
  setMeta(head, "property", "og:image:alt", chrome.imageAlt);
  setMeta(head, "name", "twitter:card", "summary_large_image");
}

/** Pages the sitemap lists: every page search engines may index (the gallery asks not to be). */
function indexable(page: SitePage): boolean {
  return page.path !== "/explore";
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * The sitemap of portifact.com: every translated page in every language, each with the same
 * `hreflang` alternates as its head, and the legal pages once, in English, the address their
 * translations name as canonical.
 */
export function sitemapXml(pages: readonly SitePage[] = SITE_PAGES): string {
  const entries = pages.filter(indexable).flatMap((page) => {
    if (page.kind === "legal") {
      return [`<url><loc>${escapeXml(`${SITE_ORIGIN}${page.path}`)}</loc></url>`];
    }
    const alternates = [
      ...LOCALE_CODES.map(
        (code) =>
          `<xhtml:link rel="alternate" hreflang="${code}" href="${escapeXml(`${SITE_ORIGIN}${sitePath(page.path, code)}`)}"/>`,
      ),
      `<xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(`${SITE_ORIGIN}${page.path}`)}"/>`,
    ].join("");
    return LOCALE_CODES.map(
      (code) =>
        `<url><loc>${escapeXml(`${SITE_ORIGIN}${sitePath(page.path, code)}`)}</loc>${alternates}</url>`,
    );
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

/** robots.txt of portifact.com: everything may be crawled, and the sitemap says what to index. */
export const ROBOTS_TXT = `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;

/**
 * A link that chooses a language: the page in it with `?lang=`, which the Worker keeps as the
 * visitor's choice before it sends them to the page without the parameter
 * (apps/app/src/site-language.ts). Without it, a visitor with an earlier choice would be sent
 * back to that language.
 */
export function choiceHref(path: string, locale: LocaleCode): string {
  return `${sitePath(path, locale)}?${LOCALE_PARAM}=${locale}`;
}

function renderSwitchers(
  document: Document,
  page: SitePage,
  locale: LocaleCode,
  chrome: SiteCatalog["chrome"],
): void {
  const links = LOCALE_CODES.map((code) => ({
    code,
    name: localeInfo(code).name,
    href: choiceHref(page.path, code),
    current: code === locale,
  }));
  for (const slot of document.querySelectorAll("[data-language-switcher]")) {
    const variant = slot.getAttribute("data-language-switcher") === "list" ? "list" : "menu";
    slot.innerHTML = languageLinksHtml({ variant, label: chrome.languageLabel, links });
    slot.removeAttribute("data-language-switcher");
  }
}

/**
 * The suggestion for a visitor whose languages prefer another one: one hidden note per other
 * language, written in that language, which the page's script may show (src/locale-suggestion.ts).
 */
function renderSuggestions(document: Document, page: SitePage, locale: LocaleCode): void {
  for (const slot of document.querySelectorAll("[data-locale-suggestions]")) {
    slot.innerHTML = LOCALE_CODES.filter((code) => code !== locale)
      .map((code) => {
        const { chrome } = SITE_CATALOGS[code];
        const { dir } = localeInfo(code);
        const href = choiceHref(page.path, code);
        return `<div data-locale-suggestion="${code}" lang="${code}" dir="${dir}" role="region" aria-label="${escapeAttribute(chrome.suggestion)}" class="border-b border-border bg-surface" hidden><div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2.5 text-sm sm:px-6"><p>${chrome.suggestion} <a href="${href}" hreflang="${code}" data-locale-link="${code}" class="font-medium text-text">${chrome.suggestionAction}</a></p><button type="button" data-locale-dismiss class="rounded-sm px-2 py-1 text-text-muted underline underline-offset-4 hover:text-text">${chrome.suggestionDismiss}</button></div></div>`;
      })
      .join("");
  }
}

function renderLegalNote(
  document: Document,
  locale: LocaleCode,
  chrome: SiteCatalog["chrome"],
): void {
  const main = document.querySelector("main");
  if (!main) return;
  // The legal text stays English, so assistive technology reads it as English.
  main.setAttribute("lang", DEFAULT_LOCALE);
  const note = document.createElement("p");
  note.setAttribute("lang", locale);
  note.setAttribute("data-legal-note", "");
  note.className =
    "mb-8 rounded-md border border-border-strong bg-surface p-4 text-sm leading-relaxed";
  note.textContent = chrome.legalNote;
  main.prepend(note);
}

function isPlanLimitRow(value: string | null): value is PlanLimitRow {
  return (PLAN_LIMIT_ROWS as readonly (string | null)[]).includes(value);
}

function isPlanName(value: string): value is PlanName {
  return (PLAN_NAMES as readonly string[]).includes(value);
}

/** Free's call to action: sign-in, the same destination as the landing's primary button. */
const FREE_ACTION_HREF = `${APP_ORIGIN}/`;

/**
 * The pricing section's cards, comparison table and note, and every plan figure in the page's
 * text (`data-plan-limit`, of Free unless `data-plan-limit-plan` names another plan), drawn
 * from `PLANS` in the page's language, so no number on the page is typed by hand. Features a
 * plan has but the product does not offer yet are listed as coming soon.
 */
function renderPlans(document: Document, locale: LocaleCode): void {
  const text = PLAN_TEXT[locale];
  // Paid plans are requested by email, and their action says so.
  const action = (plan: PlanName) =>
    plan === "free"
      ? { label: text["plans.action.free"], href: FREE_ACTION_HREF }
      : {
          href: planRequest(plan, text).href,
          label: text["plans.action.requestEmail"],
          accessibleName: fill(text["plans.action.requestEmailLabel"], {
            plan: PLAN_LABELS[plan],
          }),
        };
  const freeLimits = fill(text["plans.includedFree.limits"], {
    active: formatPlanLimit("activeArtifacts", PLANS.free.limits, [], locale, text),
    storage: formatPlanLimit("accountBytes", PLANS.free.limits, [], locale, text),
  });
  for (const slot of document.querySelectorAll("[data-plans-cards]")) {
    const cards = PLAN_NAMES.map((plan) => {
      const summary = planSummary(plan, locale, text);
      return planCardHtml({
        id: plan,
        name: summary.name,
        summary: summary.summary,
        price: summary.price,
        includedLabel: summary.includedLabel,
        // Free's card also names its main limits, which the table repeats for every plan.
        included: plan === "free" ? [...summary.included, freeLimits] : summary.included,
        comingSoonLabel: text["plans.comingSoon"],
        comingSoon: summary.comingSoon,
        action: action(plan),
      });
    });
    slot.innerHTML = `<div class="grid grid-cols-1 gap-6 sm:grid-cols-2 xl:grid-cols-4">${cards.join("")}</div>`;
  }
  for (const slot of document.querySelectorAll("[data-plans-table]")) {
    slot.innerHTML = planTableHtml({
      caption: text["plans.table.caption"],
      rowHeader: text["plans.table.limit"],
      plans: PLAN_NAMES.map((plan) => ({ id: plan, name: PLAN_LABELS[plan] })),
      rows: [
        {
          id: "price",
          label: text["plans.table.price"],
          cells: PLAN_NAMES.map((plan) => {
            const { amount, unit } = formatPlanPrice(plan, locale, text);
            return unit ? `${amount} ${unit}` : amount;
          }),
        },
        ...planComparison(locale, text).map(({ row, label, cells }) => ({
          id: row,
          label,
          cells: cells.map((cell) => cell.value),
        })),
      ],
    });
  }
  for (const note of document.querySelectorAll("[data-plans-note]")) {
    note.textContent = text["plans.price.note"];
  }
  for (const figure of document.querySelectorAll("[data-plan-limit]")) {
    const row = figure.getAttribute("data-plan-limit");
    const plan = figure.getAttribute("data-plan-limit-plan") ?? "free";
    if (!isPlanLimitRow(row) || !isPlanName(plan)) {
      throw new Error(`Unknown plan figure: ${row} of ${plan}`);
    }
    figure.textContent = formatPlanLimit(
      row,
      PLANS[plan].limits,
      PLANS[plan].perSeat,
      locale,
      text,
    );
  }
}

/**
 * Renders one page in one language, in place: its text, `lang` and `dir`, canonical and
 * alternate links, links to the other pages in the same language, the language switchers and
 * the suggestion notes. Returns the marker keys the catalog lacks; the build fails on any.
 */
export function renderSitePage(
  document: Document,
  page: SitePage,
  locale: LocaleCode,
  catalogs: Readonly<Record<LocaleCode, SiteCatalog>> = SITE_CATALOGS,
): string[] {
  const catalog = catalogs[locale];
  const missing = locale === DEFAULT_LOCALE ? [] : localizeDocument(document, catalog.pages);
  const root = document.documentElement;
  root.setAttribute("lang", locale);
  root.setAttribute("dir", localeInfo(locale).dir);
  renderHead(document, page, locale);
  renderSocial(document, page, locale, catalog.chrome);
  renderPlans(document, locale);
  if (locale !== DEFAULT_LOCALE) {
    for (const anchor of document.querySelectorAll("a[href]")) {
      const href = localizedHref(anchor.getAttribute("href") ?? "", locale);
      if (href) anchor.setAttribute("href", href);
    }
    if (page.kind === "legal") renderLegalNote(document, locale, catalog.chrome);
  }
  renderSwitchers(document, page, locale, catalog.chrome);
  renderSuggestions(document, page, locale);
  stripMarkers(document);
  return missing;
}
