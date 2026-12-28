import { readFileSync } from "node:fs";
import { LOCALES } from "@portifact/contracts/locales";
import { PLAN_GRACE_DAYS } from "@portifact/contracts/plans";
import { TERMS_VERSION } from "@portifact/contracts/terms-version";
import { GRACE_WAIT_MAX_MS } from "@portifact/domain";
import { describe, expect, it } from "vitest";
import { fillTermsVersion, TERMS_DATE } from "./terms-version.ts";

const source = (name: string) => readFileSync(new URL(`../${name}.html`, import.meta.url), "utf8");
/** A page as it is published, with the version and date of the terms filled in. */
const read = (name: string) => fillTermsVersion(source(name));

const LEGAL = [
  { slug: "terms", title: "Terms of Service" },
  { slug: "privacy", title: "Privacy Policy" },
  { slug: "acceptable-use", title: "Acceptable Use Policy" },
  { slug: "dpa", title: "Data Processing Addendum" },
];

function legalLinks(html: string): string[] {
  const nav = /<nav\b[^>]*\baria-label="Legal"[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
  return [...nav.matchAll(/href="([^"]+)"/g)].map((match) => match[1] ?? "");
}

describe("legal pages", () => {
  for (const { slug, title } of LEGAL) {
    describe(slug, () => {
      const html = read(slug);

      it("has the landmarks, one h1 and its title", () => {
        expect(html).toMatch(/<html lang="en"[\s>]/);
        expect(html).toContain('href="#main"');
        expect(html).toContain('<main id="main"');
        expect(html.match(/<h1\b/g)).toHaveLength(1);
        expect(html).toContain(`>${title}</h1>`);
        expect(html).toMatch(new RegExp(`<title[^>]*>${title}: Portifact</title>`));
        expect(html).toContain(`<link rel="canonical" href="https://portifact.com/${slug}" />`);
        for (const img of html.match(/<img\b[^>]*>/g) ?? []) expect(img).toMatch(/\balt="[^"]+"/);
      });

      it("shows the current version and date, with no draft notice", () => {
        expect(html).not.toContain("Draft pending legal review");
        expect(html).toContain(`<span data-terms-version>${TERMS_VERSION}</span>`);
        expect(html).toContain(`<time datetime="${TERMS_VERSION}">${TERMS_DATE}</time>`);
      });

      it("takes them from the code alone, and never repeats the current date by hand", () => {
        expect(source(slug)).toContain("<span data-terms-version>{{TERMS_VERSION}}</span>");
        expect(source(slug)).not.toContain(TERMS_VERSION);
        expect(source(slug)).not.toContain(TERMS_DATE);
        expect(html).not.toMatch(/\{\{|\}\}/);
      });

      it("links every table of contents entry to a section heading", () => {
        const toc = /<nav aria-labelledby="toc-heading"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
        const targets = [...toc.matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
        expect(targets.length).toBeGreaterThan(3);
        for (const id of targets) {
          expect(html).toContain(`<section id="${id}" aria-labelledby="${id}-heading"`);
          expect(html).toContain(`<h2 id="${id}-heading"`);
        }
      });

      it("links the four legal pages from its footer and marks itself as current", () => {
        expect(legalLinks(html)).toEqual(["/terms", "/privacy", "/acceptable-use", "/dpa"]);
        expect(html).toMatch(new RegExp(`href="/${slug}"[^>]*aria-current="page"`));
      });

      it("loads no script, so it works without JavaScript under the strict CSP", () => {
        expect(html).not.toMatch(/<script\b/);
        expect(html).not.toMatch(/<style\b/);
        expect(html).not.toMatch(/\son[a-z]+=/);
      });

      it("keeps headings free of trailing periods and has no em dashes", () => {
        for (const match of html.matchAll(/<(h[1-6]|title)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
          expect((match[2] ?? "").replace(/<[^>]+>/g, "").trim()).not.toMatch(/\.$/);
        }
        expect(html).not.toContain("—");
      });

      it("gives every table a caption and header cells", () => {
        for (const table of html.match(/<table\b[\s\S]*?<\/table>/g) ?? []) {
          expect(table).toMatch(/<caption\b[^>]*>[^<]+<\/caption>/);
          expect(table).toContain('<th scope="col"');
          expect(table).toContain('<th scope="row"');
        }
      });
    });
  }

  it("covers what each document needs", () => {
    const terms = read("terms");
    for (const text of [
      "18 or older",
      "State of Florida",
      "Limitation of liability",
      "Disclaimers",
      "Changes to these terms",
      "Ending your use",
      "abuse@portifact.com",
      "rights needed to host",
      "30 days",
      "six months",
      'id="suggestions"',
      "you grant the customer that holds the artifact's personal space or workspace a non-exclusive",
      "Accepting and rejecting require an authorized person's dashboard session",
      "If there are only change-list items, successful acceptance records those items without publishing a version",
      "This is not a blanket waiver of moral rights",
    ]) {
      expect(terms, text).toContain(text);
    }
    const privacy = read("privacy");
    for (const text of [
      "privacy@portifact.com",
      "Cloudflare",
      "Cloudflare Email Service",
      "Google and GitHub",
      "How long we keep it",
      "Access logs (who opened an artifact and when)",
      "__Host-pf.session_token",
      "__Host-pf_terms",
      "<strong>Edit suggestions.</strong>",
      "<strong>Change lists.</strong>",
      "preview.portifact.dev",
      "Change list items",
      "This endpoint does not read or set cookies",
      "a deleted-account label does not remove personal information",
      "Eligibility or access expiry does not mean instantaneous erasure from storage",
    ]) {
      expect(privacy, text).toContain(text);
    }
    const aup = read("acceptable-use");
    for (const text of [
      "phishing",
      "malware",
      "mines cryptocurrency",
      "sexually explicit",
      "pirated",
      "impersonates",
      "abuse@portifact.com",
    ]) {
      expect(aup, text).toContain(text);
    }
    const dpa = read("dpa");
    for (const text of [
      "Implementing Decision (EU) 2021/914",
      "Module Two",
      "Module Three",
      "International Data Transfer Addendum",
      "Swiss Federal Data Protection and Information Commissioner",
      "without undue delay",
      "Module Three (processor to processor) where you are a processor acting with your controller's authorization",
      "at least 14 days' notice",
      "specific written authorization",
      "private written annex",
      "Cloudflare, Inc.",
      'id="annex-i"',
      'id="annex-ii"',
      'id="subprocessors"',
      "change lists and drafts of edits",
    ]) {
      expect(dpa, text).toContain(text);
    }
  });

  it("describes files and screenshots on comments as the product handles them (decision 0029)", () => {
    const terms = read("terms");
    for (const text of [
      "Ownership of files and screenshots attached to comments remains with the respective rights holders",
      "attaching a file permits authorized recipients to view, download and retain it",
      "grants no unrelated redistribution rights",
      "stay in your browser until you post the comment and are uploaded only then",
      "Changing access does not invalidate issued links",
      "The version of November 15, 2026 added files and screenshots on comments",
      "<code>portifact export</code> downloads every file",
      "up to 4 files to a comment or reply",
      "each up to 10 MB (1 MB for text)",
      "from its contents, not its name",
      "Files can be added only from the dashboard",
      "Files attached to comments</th>",
    ]) {
      expect(terms, text).toContain(text);
    }
    const privacy = read("privacy");
    for (const text of [
      "<strong>Files on comments.</strong>",
      "If an upload is not posted with its comment within an hour",
      "we never capture your screen or the artifact ourselves",
      "a file you remove or a comment you abandon is never uploaded",
      "We cannot recall copies already downloaded.",
      "Recorded deletions are reapplied during restore, subject to the backup limitations below.",
      "Unreferenced attachment objects are removed after reconciliation.",
      "Files on comments</th>",
    ]) {
      expect(privacy, text).toContain(text);
    }
    expect(read("dpa")).toContain("files and screenshots attached to them");
    expect(read("dpa")).toContain("of files attached to comments");
    expect(read("acceptable-use")).toContain("every comment and every file attached to one");
    expect(read("acceptable-use")).toContain(
      "a small file or a single screenshot is not an exception",
    );
  });

  it("describes artifact data as the product handles it (decision 0026)", () => {
    const terms = read("terms");
    expect(terms).not.toContain("servers or databases for your content");
    for (const text of [
      'id="artifact-data"',
      "The version of November 16, 2026, which replaced the version of November 15, 2026, added one optional feature, artifact data",
      "It belongs to the artifact, not to a version.",
      "never their email address or account ID",
      "The permission lasts up to 30 days in that browser",
      "a revocation takes effect within a minute",
      "Saving needs the current version of these terms",
      "A service token reaches it only with the data scopes an admin grants the token",
      "renewed every minute by the same sign-in or permission that opened it",
      "Artifact data does not count in the space's storage quota",
      "we may pause new writes and new live connections; that pause never blocks reads, exports or deletions",
      "These terms instruct us, on the customer's behalf",
      "which lasts up to 7 days in that browser",
      "Each permission gets a new ID",
      "You cannot run SQL or custom server-side code on it",
      "accepts these terms and confirms the visitor is 18 or older",
      "there is no account-based self-service history",
      "to read, reproduce, retain, export, modify and delete what they save",
      "lists every artifact where you saved as a signed-in visitor, whether or not your permission still exists",
      "It runs on our side, in steps of up to 500 of your documents",
      "up to 5 times a day for each artifact",
      "anything you save afterwards stays, and you can ask again",
      "We keep the request until it is delivered, and retry it",
      "by email to that visitor too",
      "no further artifact can start holding data",
      "Artifacts that can hold artifact data</th>",
      "Artifact data of one artifact</th>",
      "<code>portifact data export</code>",
      "Documents you saved in other people's artifacts</th>",
      'Not part of the "Download your data" page or <code>portifact export</code>',
      "Artifact data is not deleted when a plan ends, is removed or is lowered",
    ]) {
      expect(terms, text).toContain(text);
    }
    const privacy = read("privacy");
    for (const text of [
      "About artifact data</h3>",
      "The version of November 16, 2026, which replaced the version of November 15, 2026, added one optional feature, artifact data",
      "never your account ID or email address from us",
      "no account, name, email or network address",
      "under a keyed identifier derived from it, never the address itself, which is pseudonymous",
      "passed to Cloudflare Turnstile",
      "its stored hashes are removed when it is used or by cleanup after it expires",
      "once the erasure of that account's documents in the artifact has finished, and is then deleted by a scheduled cleanup",
      "It stays pending until the email is delivered, waiting while our email capacity is used up",
      "The record is deleted 30 days after the request is delivered or we resolve it",
      "Requests about what you saved in an artifact's data</th>",
      "Status records of deleting what you saved in an artifact</th>",
      "the deletion covers what you created or edited up to the moment you asked",
      "Each admin's email is marked sent only once our email provider accepts it",
      "portifact.sharedData.download.",
      "the data authors a decision names included",
      "per-visitor connection-rate counters remain",
      "This depends on the activity, not on whether the space is personal or used for work.",
      "What visitors save from the page is not recorded in the audit log.",
      "Artifact data is not in these database backups and is not restored from them",
      "revoked permissions to save artifact data",
      "Permissions to save artifact data</th>",
      "Records linking an account to its ID in an artifact's data</th>",
      "with a hint for western North America",
      "Choosing Allow before a page saves what you enter is a choice you make in the product",
      "see every artifact where you saved as a signed-in visitor",
    ]) {
      expect(privacy, text).toContain(text);
    }
    const dpa = read("dpa");
    for (const text of [
      "the data their pages save (artifact data",
      "For artifact data, your instructions also include these",
      "visitors who save data in its artifacts, including people without an account",
      "Stores each artifact's data in its own SQLite database",
      "Cloudflare's storage for artifact data can keep earlier states for up to 30 days",
      "whose pages collect it, since whoever determines why a page collects data acts as its controller",
      "people whose information visitors include in what they save",
      "we do not collect additional identity information solely to identify otherwise unidentifiable visitors",
    ]) {
      expect(dpa, text).toContain(text);
    }
    const aup = read("acceptable-use");
    for (const text of [
      'id="artifact-data"',
      "everything saved in an artifact's data",
      "Do not collect data from visitors without telling them.",
      "Do not ask visitors for passwords, sign-in codes, payment card details or other credentials",
      "to track people across sites or artifacts",
      "you need not discover identifiers the page does not show",
      "by email to that visitor too",
    ]) {
      expect(aup, text).toContain(text);
    }
  });

  it("describes webhooks, audit streams, GitHub federation and the EU as available (2026-11-17)", () => {
    const section = (html: string, id: string) => {
      const start = html.indexOf(`<section id="${id}"`);
      return html.slice(start, html.indexOf("</section>", start));
    };
    const moved = [
      "Webhooks.",
      "Audit streams.",
      "GitHub Actions federation.",
      "Data kept in the EU.",
    ];
    for (const slug of ["terms", "privacy"]) {
      const html = read(slug);
      const notYet = section(html, "not-yet-available");
      for (const name of moved) {
        expect(notYet, `${slug}: ${name}`).not.toContain(`<strong>${name}</strong>`);
        expect(html, `${slug}: ${name}`).toContain(`<strong>${name}</strong>`);
      }
      for (const name of ["Issue integrations.", "Slack link previews.", "Single sign-on."]) {
        expect(notYet, `${slug}: ${name}`).toContain(`<strong>${name}</strong>`);
      }
    }
    const terms = read("terms");
    expect(terms).toContain(
      "The version of November 17, 2026, which replaced the version of November 16, 2026, made webhooks",
    );
    expect(section(terms, "webhooks")).toContain("<strong>Audit streams.</strong>");
    expect(section(terms, "automation")).toContain("<strong>GitHub Actions federation.</strong>");
    expect(section(terms, "workspaces")).toContain("<strong>Data kept in the EU.</strong>");
    const privacy = read("privacy");
    expect(privacy).not.toContain("Keeping data in the EU is not offered yet");
    expect(section(privacy, "location")).toContain("<strong>Data kept in the EU.</strong>");
    expect(section(privacy, "retention")).toContain("Webhooks and audit streams</th>");
    // Review of PR #307: what the code keeps, and no absolute claim a typed name can break.
    for (const text of [
      "removed by periodic, bounded cleanup jobs, including while delivery is disabled",
      "Deleted webhook, audit stream and GitHub trust rule identifiers</th>",
      "service token's label",
      "Exchange security counters include the requesting IP address",
      "Names and labels supplied by users are included as entered",
      "Cloudflare may log Durable Object identifiers outside the jurisdiction",
      "Data-rights and moderation notices can additionally contain pseudonymous identifiers",
    ]) {
      expect(privacy, text).toContain(text);
    }
    expect(section(privacy, "location")).toContain(
      "<strong>To destinations a space chooses.</strong>",
    );
    expect(privacy).not.toContain("never comment text, content, credentials");
    expect(privacy).not.toContain("send GitHub nothing about you");
    expect(section(terms, "webhooks")).toContain("not engaged by us as our sub-processors");
    const dpa = read("dpa");
    expect(section(dpa, "subprocessors")).toContain("Cloudflare's EU jurisdiction");
    expect(section(dpa, "not-yet-available")).not.toContain("webhooks");
    const aup = read("acceptable-use");
    expect(section(aup, "automation")).toContain("Webhooks and audit streams may not be used");
    expect(section(aup, "not-yet-available")).not.toContain("Webhooks");
  });

  it("describes custom domains as available (2026-12-06)", () => {
    const section = (html: string, id: string) => {
      const start = html.indexOf(`<section id="${id}"`);
      return html.slice(start, html.indexOf("</section>", start));
    };
    const terms = read("terms");
    expect(terms).toContain(
      "The version of December 6, 2026, which replaced the version of November 17, 2026, made custom domains available",
    );
    expect(section(terms, "not-yet-available")).not.toContain("<strong>Custom domains.</strong>");
    const domains = section(terms, "custom-domains");
    for (const text of [
      "You are responsible for the name's DNS",
      "for three daily checks in a row",
      "7 days after the plan ends, with an email first",
      "is not served by Portifact and is your responsibility",
      "We send no HSTS header on your domain",
    ]) {
      expect(domains, text).toContain(text);
    }
    expect(section(terms, "switching")).toContain("<code>portifact domains list --json</code>");
    expect(terms).toContain("webhooks, a custom domain, artifact analytics");

    const privacy = read("privacy");
    expect(privacy).toContain(
      "The version of December 6, 2026, which replaced the version of November 17, 2026, activated custom domains",
    );
    expect(section(privacy, "not-yet-available")).not.toContain("<strong>Custom domains.</strong>");
    expect(section(privacy, "collect")).toContain("<strong>Custom domains.</strong>");
    expect(section(privacy, "collect")).toContain("go to their server instead");
    expect(section(privacy, "retention")).toContain("Custom domains</th>");
    expect(section(privacy, "location")).toContain("custom domains and their claims");
    expect(section(privacy, "cookies")).not.toContain(
      "The artifact's own address on portifact.dev</td>",
    );
    expect(section(privacy, "cookies")).toContain(
      "The artifact's own address on portifact.dev, or its custom domain",
    );

    const aup = read("acceptable-use");
    expect(section(aup, "custom-domains")).toContain(
      "A custom domain may not impersonate another person, brand or Portifact itself.",
    );
    expect(section(aup, "not-yet-available")).not.toContain("custom domain");
    expect(section(read("dpa"), "annex-ii")).toContain(
      "or from a custom domain the customer attaches",
    );
  });

  it("links the Data Processing Addendum from the Terms and the Privacy Policy", () => {
    expect(read("terms")).toContain('<a href="/dpa">Data Processing Addendum</a>');
    expect(read("privacy")).toContain('href="/dpa#subprocessors"');
  });

  it("lists every cookie Portifact sets in the Privacy Policy", () => {
    const privacy = read("privacy");
    for (const cookie of [
      "__Host-pf.session_token",
      "__Host-pf.state",
      "__Host-pf_terms",
      "__Host-pf_human",
      "__Secure-pf_theme",
      "__Secure-pf_lang",
      "__Host-pf_read",
      "__Host-pf_read_tx_",
      "__Host-pf_link",
      "__Host-pf_review",
      "__Host-pf_review_tab",
      "__Host-pf_nobar",
      "__Host-pf_grant",
      "__Host-pf_grant_tx",
    ]) {
      expect(privacy, cookie).toContain(cookie);
    }
  });

  it("opens the Terms and the Privacy Policy with what changed", () => {
    for (const slug of ["terms", "privacy"]) {
      expect(read(slug), slug).toContain(
        '<section id="what-changed" aria-labelledby="what-changed-heading"',
      );
    }
  });
});

describe("legal links", () => {
  it("are in the landing page footer with the report form and the abuse address", () => {
    const html = read("index");
    expect(legalLinks(html)).toEqual([
      "/terms",
      "/privacy",
      "/acceptable-use",
      "/dpa",
      "https://app.portifact.com/report",
      "mailto:abuse@portifact.com",
    ]);
  });

  it("are in the footer of every auth page, on the site's origin", () => {
    for (const page of ["login", "device", "consent", "report", "unsubscribe"]) {
      expect(legalLinks(read(page)), page).toEqual([
        "https://portifact.com/",
        "https://portifact.com/terms",
        "https://portifact.com/privacy",
        "https://portifact.com/acceptable-use",
        "https://portifact.com/dpa",
      ]);
    }
  });
});

describe("the version of the terms", () => {
  it("is a date after the version it replaces, which every page names", () => {
    expect(TERMS_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(TERMS_VERSION > "2026-12-26").toBe(true);
    expect(TERMS_DATE).not.toBe("Invalid Date");
    for (const name of ["terms", "privacy", "acceptable-use"]) {
      const text = read(name).replace(/<[^>]+>/g, "");
      expect(text, name).toMatch(
        new RegExp(
          `replaces the version of December 26, 2026,? and takes effect on ${TERMS_DATE}\\.`,
        ),
      );
    }
  });
});

describe("where the code runs", () => {
  const text = (name: string) =>
    read(name)
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ");

  it("names the place the app and content Workers are set to, for EU workspaces too", () => {
    for (const app of ["app", "content"]) {
      const config = readFileSync(new URL(`../../${app}/wrangler.jsonc`, import.meta.url), "utf8");
      // Google's region in Dallas: another place is another text, and another version.
      expect(config, app).toContain('"placement": { "region": "gcp:us-south1" }');
    }
    expect(text("privacy")).toContain("in a data center near Dallas, in the United States");
    expect(text("privacy")).toContain(
      "our code runs in the United States for these workspaces too",
    );
    expect(text("privacy")).not.toContain("close to each request");
    expect(text("dpa")).toContain("near Dallas, Texas, also for a workspace created in the EU");
    expect(text("dpa")).toContain("A Cloudflare data center near Dallas, Texas, United States");
    expect(text("terms")).toContain("Workspaces created in the EU are included");
  });

  it("stays true while the setting is off", () => {
    for (const name of ["privacy", "dpa"]) {
      expect(text(name), name).toMatch(
        /whenever the setting is off, .{0,40}the data center closest to each request/,
      );
    }
  });
});

describe("how long what an ended plan kept is held", () => {
  const more = GRACE_WAIT_MAX_MS / 86_400_000;
  const text = (name: string) =>
    read(name)
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ");

  it.each(["terms", "privacy", "dpa"])(
    "%s names the days and the most they can be exceeded",
    (name) => {
      expect(text(name)).toContain(
        `for ${PLAN_GRACE_DAYS} days (at most ${more} more if we cannot send`,
      );
    },
  );

  it.each(["terms", "privacy"])("%s promises no more time for an email that bounced", (name) => {
    expect(text(name)).toContain(`we keep it for up to ${more} more days while we try again`);
    expect(text(name)).toContain("This is a maximum, not a right to more time");
    expect(text(name)).toContain("an email that we sent but that did not arrive does not extend");
  });

  it("the Privacy Policy discloses the alert to the operator, and that it stays outside the EU", () => {
    const privacy = text("privacy");
    expect(privacy).toContain("which we keep until that account or workspace is deleted");
    expect(privacy).toMatch(
      /These stay in our main databases, outside the EU:.*alerts to the operator about data due to be deleted without a last reminder/,
    );
  });

  it("the dashboard names both in every language", () => {
    for (const { code } of LOCALES) {
      const file = new URL(`./dashboard/i18n/${code.toLowerCase()}.ts`, import.meta.url);
      const hint = /"data\.grace\.hint":\s*"([^"]+)"/.exec(readFileSync(file, "utf8"))?.[1] ?? "";
      expect(hint.match(/\d+/g), code).toEqual([`${PLAN_GRACE_DAYS}`, `${more}`]);
    }
  });
});
