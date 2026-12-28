// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LOCALE_CODES, LOCALES, localeInfo } from "@portifact/contracts/locales";
import { THEME_SCRIPT } from "@portifact/contracts/theme";
import { axeViolations } from "@portifact/ui/testing";
import { describe, expect, it } from "vitest";
import { collectMessages, localizeDocument, markupOf, stripMarkers } from "./markers.ts";
import { SITE_CATALOGS } from "./site/catalogs.ts";
import {
  choiceHref,
  localePrefix,
  localizedFile,
  ROBOTS_TXT,
  SITE_PAGES,
  type SitePage,
  SOCIAL_IMAGE,
  sitemapXml,
  sitePath,
} from "./site.ts";
import { renderBundle, renderSiteHtml, sitePageForPath } from "./site-build.ts";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "../..");
const source = (page: SitePage) => readFileSync(join(WEB, page.file), "utf8");

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

const page = (file: string) => SITE_PAGES.find((candidate) => candidate.file === file) as SitePage;
const LANDING = page("index.html");
const TERMS = page("terms.html");
const MCP = page("mcp-compatibility.html");

/** Every marker of the site's English pages with its text. */
const english = new Map<string, string>();
for (const sitePage of SITE_PAGES) {
  for (const [key, text] of collectMessages(parse(source(sitePage)))) english.set(key, text);
}

const hrefsOf = (html: string) =>
  [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1] ?? "").sort();

describe.each(LOCALE_CODES.filter((code) => code !== "en"))("the %s site catalog", (code) => {
  const { pages, chrome } = SITE_CATALOGS[code];

  it("translates every marker of the site's pages, and nothing else", () => {
    expect(Object.keys(pages).sort()).toEqual([...english.keys()].sort());
  });

  it("keeps the English markup and links of every message", () => {
    for (const [key, text] of english) {
      const translated = pages[key] ?? "";
      expect(markupOf(translated).sort(), key).toEqual(markupOf(text).sort());
      expect(hrefsOf(translated), key).toEqual(hrefsOf(text));
      expect(translated.trim(), key).not.toBe("");
    }
  });

  it("has no em or en dashes", () => {
    for (const text of [...Object.values(pages), ...Object.values(chrome)]) {
      expect(text).not.toMatch(/[–—]/);
    }
  });
});

describe.each(LOCALE_CODES.filter((code) => code !== "en"))("the %s pages", (code) => {
  const prefix = `/${code.toLowerCase()}`;

  it.each(SITE_PAGES.map((sitePage) => [sitePage.file, sitePage] as const))(
    "render %s with its language, canonical, alternates and switchers",
    (_file, sitePage) => {
      const document = parse(renderSiteHtml(source(sitePage), sitePage, code));
      expect(document.documentElement.lang).toBe(code);
      expect(document.documentElement.dir).toBe(localeInfo(code).dir);
      const own = `https://portifact.com${prefix}${sitePage.path}`;
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
        sitePage.kind === "legal" ? `https://portifact.com${sitePage.path}` : own,
      );
      const alternates = [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map(
        (link) => link.getAttribute("hreflang"),
      );
      expect(alternates).toEqual(sitePage.kind === "legal" ? [] : [...LOCALE_CODES, "x-default"]);
      expect(
        document.querySelector('meta[property="og:url"]')?.getAttribute("content") ?? own,
      ).toBe(own);
      const switchers = document.querySelectorAll("nav[aria-label]");
      const languageNavs = [...switchers].filter((nav) => nav.querySelector("a[hreflang]"));
      expect(languageNavs.length).toBeGreaterThanOrEqual(1);
      for (const nav of languageNavs) {
        expect(nav.getAttribute("aria-label")).toBe(SITE_CATALOGS[code].chrome.languageLabel);
        const links = [...nav.querySelectorAll("a[hreflang]")];
        expect(links.map((link) => link.textContent)).toEqual(LOCALES.map((l) => l.name));
        expect(links.map((link) => link.getAttribute("lang"))).toEqual([...LOCALE_CODES]);
        expect(nav.querySelector('a[aria-current="true"]')?.getAttribute("href")).toBe(
          `${prefix}${sitePage.path}?lang=${code}`,
        );
      }
      expect(document.documentElement.outerHTML).not.toContain("data-i18n");
      if (sitePage.kind === "translated") {
        expect(document.title).not.toBe(parse(source(sitePage)).title);
      }
    },
  );

  it("passes the accessibility checks on the landing", async () => {
    const rendered = parse(renderSiteHtml(source(LANDING), LANDING, code));
    document.documentElement.lang = code;
    document.body.innerHTML = rendered.body.innerHTML;
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe("legal pages", () => {
  it("never mark the legal text itself, which stays English in every language", () => {
    for (const legal of SITE_PAGES.filter((candidate) => candidate.kind === "legal")) {
      const main = parse(source(legal)).querySelector("main");
      expect(main, legal.file).not.toBeNull();
      expect(collectMessages(main as HTMLElement).size, legal.file).toBe(0);
    }
  });
});

it("puts CSS before JavaScript only on the emitted English homepage", () => {
  const script = '<script type="module" src="/assets/main.js"></script>';
  const preload = '<link rel="modulepreload" href="/assets/shared.js">';
  const css = '<link rel="stylesheet" href="/assets/main.css">';
  const theme = `<script>${THEME_SCRIPT}</script>`;
  const original = `${script}${preload}${css}${theme}`;
  const asset = { type: "asset", source: `<html><head>${original}</head><body></body></html>` };
  const landing = { ...asset };
  const terms = { ...asset };
  const emitted = new Map<string, string>();
  renderBundle(
    {
      emitFile({ fileName, source }) {
        emitted.set(fileName, source);
        return fileName;
      },
    },
    { [LANDING.file]: landing, [TERMS.file]: terms },
  );

  expect(landing.source).toContain(`${css}${script}${preload}${theme}`);
  expect(emitted.get("es/index.html")).toContain(original);
  expect(terms.source).toContain(original);
});

describe("renderSiteHtml", () => {
  it.each(LOCALE_CODES)("links the %s hero to the walkthrough without leaving the page", (code) => {
    const document = parse(renderSiteHtml(source(LANDING), LANDING, code));
    const link = document.querySelector('section[aria-labelledby="hero-title"] a[href="#how"]');
    expect(link?.textContent?.trim()).toBeTruthy();
    const walkthrough = document.getElementById("how");
    expect(walkthrough?.querySelector("h2")?.textContent?.trim()).toBeTruthy();
    expect(walkthrough?.querySelectorAll("ol > li")).toHaveLength(5);
  });

  it("renders the English landing in place with its alternates and switchers", () => {
    const document = parse(renderSiteHtml(source(LANDING), LANDING, "en"));
    expect(document.documentElement.lang).toBe("en");
    expect(document.documentElement.dir).toBe("ltr");
    const head = document.head;
    expect(head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://portifact.com/",
    );
    expect(
      [...head.querySelectorAll('link[rel="alternate"]')].map((link) => [
        link.getAttribute("hreflang"),
        link.getAttribute("href"),
      ]),
    ).toEqual([
      ["en", "https://portifact.com/"],
      ["es", "https://portifact.com/es/"],
      ["pt-BR", "https://portifact.com/pt-br/"],
      ["fr", "https://portifact.com/fr/"],
      ["de", "https://portifact.com/de/"],
      ["ru", "https://portifact.com/ru/"],
      ["ja", "https://portifact.com/ja/"],
      ["zh-CN", "https://portifact.com/zh-cn/"],
      ["x-default", "https://portifact.com/"],
    ]);
    const switchers = document.querySelectorAll('nav[aria-label="Language"]');
    expect(switchers.length).toBeGreaterThanOrEqual(2);
    for (const nav of switchers) {
      const current = nav.querySelector('a[aria-current="true"]');
      // Each link is a choice the Worker keeps before it drops the parameter.
      expect(current?.getAttribute("href")).toBe("/?lang=en");
      expect(nav.querySelector('a[hreflang="es"]')?.getAttribute("href")).toBe("/es/?lang=es");
      expect(nav.querySelector('a[hreflang="es"]')?.getAttribute("lang")).toBe("es");
      expect(nav.querySelector('a[hreflang="es"]')?.textContent).toBe("Español");
    }
    // The English page carries the hidden Spanish suggestion, written in Spanish.
    const note = document.querySelector('[data-locale-suggestion="es"]');
    expect(note?.hasAttribute("hidden")).toBe(true);
    expect(note?.getAttribute("lang")).toBe("es");
    expect(note?.querySelector("a")?.getAttribute("href")).toBe("/es/?lang=es");
    expect(document.querySelector("[data-i18n]")).toBeNull();
    expect(document.documentElement.outerHTML).not.toContain("data-i18n");
  });

  it("renders the Spanish landing with Spanish text and links that keep the language", () => {
    const html = renderSiteHtml(source(LANDING), LANDING, "es");
    const document = parse(html);
    expect(document.documentElement.lang).toBe("es");
    expect(document.title).toBe(SITE_CATALOGS.es.pages[titleKey(LANDING)]);
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://portifact.com/es/",
    );
    expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(
      "https://portifact.com/es/",
    );
    const hrefs = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/es/terms");
    expect(hrefs).toContain("/es/mcp-compatibility");
    expect(hrefs).not.toContain("/terms");
    expect(hrefs).toContain("https://app.portifact.com/?lang=es");
    // Hash links, external links and the notices stay as they are.
    expect(hrefs).toContain("#install");
    expect(hrefs).toContain("/third-party-notices");
    expect(hrefs).toContain("https://github.com/leynier/portifact");
    expect(
      document.querySelector('nav[aria-label="Idioma"] a[aria-current="true"]'),
    ).not.toBeNull();
    expect(document.querySelector('[data-locale-suggestion="en"]')?.getAttribute("lang")).toBe(
      "en",
    );
    expect(document.querySelector('[data-locale-suggestion="es"]')).toBeNull();
    expect(html).not.toContain("data-i18n");
  });

  it("keeps the transcripts and the agent prompt in English", () => {
    const englishPage = parse(renderSiteHtml(source(LANDING), LANDING, "en"));
    const spanishPage = parse(renderSiteHtml(source(LANDING), LANDING, "es"));
    expect(spanishPage.getElementById("agent-prompt")?.textContent).toBe(
      englishPage.getElementById("agent-prompt")?.textContent,
    );
    // The CLI transcripts that `bun run landing:shots` writes are the real output, in English.
    const transcripts = (document: Document) =>
      [...document.querySelectorAll("pre")].map((element) => element.textContent);
    expect(transcripts(englishPage).length).toBeGreaterThan(0);
    expect(transcripts(spanishPage)).toEqual(transcripts(englishPage));
  });

  it("renders a Spanish legal page around the English text, which governs", () => {
    const document = parse(renderSiteHtml(source(TERMS), TERMS, "es"));
    expect(document.documentElement.lang).toBe("es");
    const main = document.querySelector("main");
    expect(main?.getAttribute("lang")).toBe("en");
    const note = main?.querySelector("[data-legal-note]");
    expect(note?.getAttribute("lang")).toBe("es");
    expect(note?.textContent).toBe(SITE_CATALOGS.es.chrome.legalNote);
    expect(main?.querySelector("h1")?.textContent).toBe("Terms of Service");
    // The English page is the one to index; no alternates point at a copy of the same text.
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://portifact.com/terms",
    );
    expect(document.head.querySelectorAll('link[rel="alternate"]')).toHaveLength(0);
    // Its links to the other legal pages stay in Spanish.
    expect(document.querySelector('a[href="/es/privacy"]')).not.toBeNull();
  });

  it("keeps the English legal text identical in every language", () => {
    const text = (locale: "en" | "es") => {
      const main = parse(renderSiteHtml(source(TERMS), TERMS, locale)).querySelector("main");
      main?.querySelector("[data-legal-note]")?.remove();
      for (const link of main?.querySelectorAll("a[href]") ?? []) link.removeAttribute("href");
      return main?.textContent;
    };
    expect(text("es")).toBe(text("en"));
  });

  it("translates the MCP compatibility page whole", () => {
    const document = parse(renderSiteHtml(source(MCP), MCP, "es"));
    expect(document.documentElement.lang).toBe("es");
    expect(document.querySelector("main")?.hasAttribute("lang")).toBe(false);
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      "https://portifact.com/es/mcp-compatibility",
    );
  });

  it("keeps the inline theme script byte for byte, so its CSP hash still allows it", () => {
    // Vite adds the script to the built English page; the localized pages are rendered from it.
    const built = source(LANDING).replace("</head>", `<script>${THEME_SCRIPT}</script></head>`);
    for (const locale of LOCALE_CODES) {
      const html = renderSiteHtml(built, LANDING, locale);
      expect(html, locale).toContain(`<script>${THEME_SCRIPT}</script>`);
    }
  });

  it("fails on a marker the catalog lacks, naming it", () => {
    const html = source(LANDING).replace("<main", '<p data-i18n="landing.missing.key">x</p><main');
    expect(() => renderSiteHtml(html, LANDING, "es")).toThrow("landing.missing.key");
  });

  it("passes the accessibility checks in Spanish", async () => {
    const rendered = parse(renderSiteHtml(source(LANDING), LANDING, "es"));
    document.documentElement.lang = "es";
    document.body.innerHTML = rendered.body.innerHTML;
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

/** The marker key of a page's `<title>`. */
function titleKey(sitePage: SitePage): string {
  return parse(source(sitePage)).querySelector("title")?.getAttribute("data-i18n") ?? "";
}

describe("site paths", () => {
  it("prefix every language but English, in lowercase", () => {
    expect(localePrefix("en")).toBe("");
    expect(localePrefix("pt-BR")).toBe("/pt-br");
    expect(localePrefix("zh-CN")).toBe("/zh-cn");
    expect(sitePath("/terms", "zh-CN")).toBe("/zh-cn/terms");
    expect(localizedFile(LANDING, "pt-BR")).toBe("pt-br/index.html");
    expect(localePrefix("es")).toBe("/es");
    expect(sitePath("/", "es")).toBe("/es/");
    expect(sitePath("/terms", "es")).toBe("/es/terms");
    expect(sitePath("/terms", "en")).toBe("/terms");
    expect(choiceHref("/", "pt-BR")).toBe("/pt-br/?lang=pt-BR");
    expect(choiceHref("/terms", "en")).toBe("/terms?lang=en");
    expect(localizedFile(LANDING, "es")).toBe("es/index.html");
    expect(localizedFile(TERMS, "en")).toBe("terms.html");
  });

  it("map dev-server paths to a page and a language", () => {
    expect(sitePageForPath("/es/")).toMatchObject({ locale: "es", file: "index.html" });
    expect(sitePageForPath("/es/terms?x=1")).toMatchObject({ locale: "es", file: "terms.html" });
    expect(sitePageForPath("/es/terms.html")).toMatchObject({ locale: "es", file: "terms.html" });
    expect(sitePageForPath("/")).toMatchObject({ locale: "en", file: "index.html" });
    expect(sitePageForPath("/index.html")).toMatchObject({ locale: "en", file: "index.html" });
    expect(sitePageForPath("/mcp-compatibility")).toMatchObject({ locale: "en" });
    expect(sitePageForPath("/zh-cn/")).toMatchObject({ locale: "zh-CN", file: "index.html" });
    expect(sitePageForPath("/pt-br/privacy")).toMatchObject({ locale: "pt-BR" });
    expect(sitePageForPath("/es/login")).toBeUndefined();
    expect(sitePageForPath("/login")).toBeUndefined();
  });
});

describe("markers", () => {
  it("translate content, attributes and the title, and report what is missing", () => {
    const document = parse(
      '<title data-i18n="t">Hi</title><p data-i18n="p">Hello <code>x</code></p><img alt="A cat" data-i18n-alt="a"><a aria-label="Go" data-i18n-aria-label="missing">x</a>',
    );
    const missing = localizeDocument(document, {
      t: "Hola",
      p: "Hola <code>x</code>",
      a: "Un gato",
    });
    expect(document.title).toBe("Hola");
    expect(document.querySelector("p")?.innerHTML).toBe("Hola <code>x</code>");
    expect(document.querySelector("img")?.getAttribute("alt")).toBe("Un gato");
    expect(document.querySelector("a")?.getAttribute("aria-label")).toBe("Go");
    expect(missing).toEqual(["missing"]);
    stripMarkers(document);
    expect(document.documentElement.outerHTML).not.toContain("data-i18n");
  });

  it("refuse one key with two different English texts", () => {
    const document = parse('<p data-i18n="k">One</p><p data-i18n="k">Two</p>');
    expect(() => collectMessages(document)).toThrow('"k"');
    const same = parse('<p data-i18n="k">One</p><span data-i18n="k">One</span>');
    expect(collectMessages(same).get("k")).toBe("One");
  });

  it("ignore keys inherited from the object prototype", () => {
    const document = parse('<p data-i18n="toString">Keep</p>');
    expect(localizeDocument(document, {})).toEqual(["toString"]);
    expect(document.querySelector("p")?.textContent).toBe("Keep");
  });
});

describe("social previews", () => {
  it.each(
    SITE_PAGES.flatMap((sitePage) => LOCALE_CODES.map((code) => [sitePage.file, code] as const)),
  )("give %s in %s its own title, address, language and the shared image", (file, code) => {
    const sitePage = page(file);
    const document = parse(renderSiteHtml(source(sitePage), sitePage, code));
    const meta = (key: string) =>
      document
        .querySelector(`meta[property="${key}"], meta[name="${key}"]`)
        ?.getAttribute("content");
    expect(meta("og:site_name")).toBe("Portifact");
    expect(meta("og:type")).toBe("website");
    expect(meta("og:url")).toBe(`https://portifact.com${sitePath(sitePage.path, code)}`);
    expect(meta("og:locale")).toBe(code.replace("-", "_"));
    expect(meta("og:image")).toBe(SOCIAL_IMAGE.url);
    expect(meta("og:image:width")).toBe("1200");
    expect(meta("og:image:height")).toBe("630");
    expect(meta("og:image:alt")).toBe(SITE_CATALOGS[code].chrome.imageAlt);
    expect(meta("twitter:card")).toBe("summary_large_image");
    expect(meta("og:title")).toBeTruthy();
    // Each tag once, so crawlers never pick a stale copy.
    for (const key of ["og:url", "og:image", "og:title", "og:locale"]) {
      expect(document.querySelectorAll(`meta[property="${key}"]`), key).toHaveLength(1);
    }
    if (sitePage.kind === "translated") {
      expect(meta("og:title")).not.toBe("");
      expect(document.title.endsWith("Portifact") || sitePage.path === "/").toBe(true);
    }
  });

  it("use a monochrome 1200 by 630 image that the site serves", () => {
    const png = readFileSync(join(WEB, "public/og-image.png"));
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(SOCIAL_IMAGE.width);
    expect(png.readUInt32BE(20)).toBe(SOCIAL_IMAGE.height);
    // Color type 0 is grayscale: no hue can appear in it.
    expect(png[25]).toBe(0);
  });

  it("describe the image in every language", () => {
    for (const code of LOCALE_CODES) {
      expect(SITE_CATALOGS[code].chrome.imageAlt.length, code).toBeGreaterThan(20);
    }
  });
});

describe("the sitemap and robots.txt", () => {
  const xml = sitemapXml();
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);

  it("list every indexable translated page in every language and the legal pages once", () => {
    for (const sitePage of SITE_PAGES) {
      if (sitePage.path === "/explore") continue;
      const codes = sitePage.kind === "legal" ? ["en" as const] : LOCALE_CODES;
      for (const code of codes) {
        expect(locs, `${sitePage.file} ${code}`).toContain(
          `https://portifact.com${sitePath(sitePage.path, code)}`,
        );
      }
    }
    const translated = SITE_PAGES.filter(
      (sitePage) => sitePage.kind === "translated" && sitePage.path !== "/explore",
    );
    const legal = SITE_PAGES.filter((sitePage) => sitePage.kind === "legal");
    expect(locs).toHaveLength(translated.length * LOCALE_CODES.length + legal.length);
    expect(new Set(locs).size).toBe(locs.length);
  });

  it("leave out the gallery, which asks search engines not to index it", () => {
    expect(locs.some((loc) => loc?.includes("/explore"))).toBe(false);
    expect(source(page("explore.html"))).toContain(
      '<meta name="robots" content="noindex,nofollow"',
    );
  });

  it("give each translated page the same alternates as its head", () => {
    const entry = /<url><loc>https:\/\/portifact\.com\/es\/connect<\/loc>(.*?)<\/url>/.exec(xml);
    const hreflangs = [...(entry?.[1] ?? "").matchAll(/hreflang="([^"]+)"/g)].map((m) => m[1]);
    expect(hreflangs).toEqual([...LOCALE_CODES, "x-default"]);
    expect(entry?.[1]).toContain('hreflang="x-default" href="https://portifact.com/connect"');
  });

  it("is well-formed XML with the sitemap namespaces", () => {
    const document = new DOMParser().parseFromString(xml, "application/xml");
    expect(document.querySelector("parsererror")).toBeNull();
    expect(xml).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
  });

  it("point robots.txt at the sitemap and allow crawling", () => {
    expect(ROBOTS_TXT).toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://portifact.com/sitemap.xml\n",
    );
  });
});
