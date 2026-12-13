import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const connect = readFileSync(new URL("../connect.html", import.meta.url), "utf8");
const explore = readFileSync(new URL("../explore.html", import.meta.url), "utf8");

describe("connect page", () => {
  it("names the brand in its title", () => {
    expect(connect).toMatch(/<title[^>]*>Connect your agent: Portifact<\/title>/);
  });

  it("names every copy button by its visible label and what it copies", () => {
    const buttons = [
      ...connect.matchAll(/<button\b([^>]*data-copy-target[^>]*)>([^<]*)<\/button>/g),
    ];
    expect(buttons).toHaveLength(4);
    const names = buttons.map(([, attributes = "", label = ""]) => {
      const name = /aria-label="([^"]+)"/.exec(attributes)?.[1] ?? "";
      expect(name.startsWith(`${label.trim()}, `)).toBe(true);
      return name;
    });
    expect(new Set(names).size).toBe(names.length);
  });

  it("describes each walkthrough screenshot and loads it without layout shift", () => {
    const figures = [...connect.matchAll(/<figure>([\s\S]*?)<\/figure>/g)].map((m) => m[1] ?? "");
    expect(figures).toHaveLength(3);
    const shots = ["dashboard-list", "review-viewer", "hero-viewer"];
    for (const [index, figure] of figures.entries()) {
      const img = /<img\b[^>]*>/.exec(figure)?.[0] ?? "";
      expect(img).toMatch(/\balt="[^"]{40,}"/);
      expect(img).toMatch(/\bwidth="\d+"/);
      expect(img).toMatch(/\bheight="\d+"/);
      expect(img).toContain('loading="lazy"');
      expect(img).toContain(`./src/assets/landing/${shots[index]}-light.webp`);
      const src = /\bsrc="([^"]+)"/.exec(img)?.[1] ?? "";
      expect(existsSync(new URL(`../${src}`, import.meta.url)), src).toBe(true);
      expect(figure).toMatch(/<figcaption\b/);
    }
  });

  it("leaves the walkthrough's time to the script, in the page's language", () => {
    expect(connect).not.toContain("0 / 60 s");
    expect(connect).toMatch(/<span id="tour-time"[^>]*><\/span>/);
  });
});

describe("public gallery page", () => {
  it("names the brand in its title", () => {
    expect(explore).toMatch(/<title[^>]*>Public gallery: Portifact<\/title>/);
  });

  it("marks the chosen filter with the selection band, never a solid inverse fill", () => {
    const chips = [...explore.matchAll(/<a href="\?(?:order|category)=[^"]+"[^>]*>/g)].map(
      (m) => m[0],
    );
    expect(chips).toHaveLength(9);
    for (const chip of chips) {
      expect(chip).toContain("current:selection-band");
      expect(chip).toContain("current:font-semibold");
      expect(chip).not.toContain("bg-surface-inverse");
    }
  });
});
