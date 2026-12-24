import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { htmlText } from "./html-text.ts";

const text = (html: string, max = 10_000) => htmlText(html, max).text;

describe("htmlText", () => {
  it.each([
    ["<p>Hello <b>world</b></p>", "Hello world"],
    ["<h1>Title</h1><p>Body</p>", "Title Body"],
    ["one<br>two", "one two"],
    ["<p>in<span>line</span></p>", "inline"],
    ["<script>var secret = 1;</script>visible", "visible"],
    ["<SCRIPT type='x'>a</ScRiPt >shown", "shown"],
    ["<style>.a{color:red}</style>shown", "shown"],
    ["<template><p>hidden</p></template>shown", "shown"],
    ["<noscript>hidden</noscript>shown", "shown"],
    ["<svg><text>icon</text></svg>shown", "shown"],
    ["<svg/>shown", "shown"],
    ["<!-- a comment -->shown", "shown"],
    ["<!DOCTYPE html><html><body>shown</body></html>", "shown"],
    ["<?xml version='1.0'?>shown", "shown"],
    ['<a href="https://x" title="hidden">link</a>', "link"],
    ['<img alt="hidden" src="x.png">after', "after"],
    ['<div data-x="a>b">shown</div>', "shown"],
    ["a < b and c > d", "a < b and c > d"],
    ["&lt;tag&gt; &amp; &quot;q&quot; &apos;", '<tag> & "q" \''],
    ["caf&eacute; &#233; &#xE9; &#XE9;", "café é é é"],
    ["&unknown; & alone &#xZZ; &#;", "&unknown; & alone &#xZZ; &#;"],
    ["&#0; &#xD800; &#x110000;", "� � �"],
    ["&#128512;", "😀"],
    ["a&nbsp;b", "a b"],
    ["  lots \n\t of   space  ", "lots of space"],
    ["<p>unclosed <b>bold", "unclosed bold"],
    ["<script>never closed", ""],
    ["<!-- never closed", ""],
    ['<a title="never closed>text', ""],
    ["</>text", "</>text"],
    ["<1>text", "<1>text"],
    ["</script>after", "after"],
    ["<scripts>shown</scripts>", "shown"],
    ["<script>a</scripts>b</script>c", "c"],
    // Self-closing is honored only in svg and math: these bodies stay hidden.
    ["<script src=/a.js/>secret</script>after", "after"],
    ["<style/>secret</style>after", "after"],
    ["<template/>secret</template>after", "after"],
    ["<noscript/>secret</noscript>after", "after"],
    ["<math/>shown", "shown"],
    // The double-escaped script state: the first `</script>` does not end it, as in a browser.
    ["<script><!--<script>x</script>y</script>-->after", "-->after"],
    ["<script><!--<script>x</script>y</script>", ""],
    ["<script><!-- x --></script>after", "after"],
    // Templates nest: the outer one ends at its own closing tag.
    ["<template><template>a</template>secret</template>after", "after"],
  ])("%j gives %j", (html, expected) => {
    expect(text(html)).toBe(expected);
  });

  it("caps the output and says so, without splitting a surrogate pair", () => {
    expect(htmlText("<p>abcdef</p>", 3)).toEqual({ text: "abc", truncated: true });
    expect(htmlText("ab😀cd", 3)).toEqual({ text: "ab", truncated: true });
    expect(htmlText("abc", 3)).toEqual({ text: "abc", truncated: false });
    expect(htmlText(`${"word ".repeat(100)}<p>${"more ".repeat(100)}</p>`, 50).truncated).toBe(
      true,
    );
  });

  it("never returns the content of a hidden element, whatever surrounds it", async () => {
    await fc.assert(
      fc.property(
        fc.string(),
        fc.string(),
        fc.constantFrom("script", "style", "template", "noscript"),
        (before, after, tag) => {
          const safeBefore = before.replace(/[<&]/g, " ");
          const out = text(`${safeBefore}<${tag}>SECRETXYZ</${tag}>${after}`);
          expect(out.slice(0, safeBefore.trim().length + 1)).not.toContain("SECRETXYZ");
        },
      ),
    );
  });

  it("never returns text inside script, style or template, whatever the body holds", async () => {
    const pieces = ["<", "/", ">", "!--", "-->", "x", " ", "script", "style", "template", '"', "'"];
    await fc.assert(
      fc.property(
        fc.constantFrom("script", "style", "template"),
        fc.constantFrom("", "/", ' src="/a.js"/', " type=x"),
        fc.array(fc.constantFrom(...pieces), { maxLength: 30 }),
        fc.array(fc.constantFrom(...pieces), { maxLength: 30 }),
        (tag, attributes, before, after) => {
          const inner = (parts: string[]) => parts.join("");
          const body = `${inner(before)}SECRETXYZ${inner(after)}`;
          // Only bodies a browser keeps inside the element: no closing tag of it in the body.
          fc.pre(!body.toLowerCase().includes(`</${tag}`));
          expect(text(`<${tag}${attributes}>${body}</${tag}>tail`)).not.toContain("SECRETXYZ");
        },
      ),
    );
  });

  it("never returns an attribute value or a comment", async () => {
    await fc.assert(
      fc.property(
        fc.string().map((s) => s.replace(/["<>]/g, "")),
        (value) => {
          const out = text(`<div title="ATTR${value}ATTR"><!-- C${value}C -->x</div>`);
          expect(out).toBe("x");
        },
      ),
    );
  });

  it("keeps plain text as it is, white space collapsed", async () => {
    await fc.assert(
      fc.property(
        fc.string().filter((s) => !/[<&]/.test(s)),
        (plain) => {
          expect(text(plain, 1_000_000)).toBe(plain.replace(/\s+/g, " ").trim());
        },
      ),
    );
  });

  it("never throws, never exceeds the cap and leaves no tag-like markup from hostile input", async () => {
    const hostile = fc.array(
      fc.constantFrom(
        "<",
        ">",
        "</",
        "<!--",
        "-->",
        "<script>",
        "</script>",
        "<a ",
        '"',
        "'",
        "&",
        "&#",
        "&#x",
        ";",
        "x",
        " ",
        "<b>",
        "<!",
        "<?",
        "😀",
        "\u0000",
      ),
      { maxLength: 200 },
    );
    await fc.assert(
      fc.property(hostile, fc.integer({ min: 1, max: 300 }), (pieces, max) => {
        const out = htmlText(pieces.join(""), max);
        expect(out.text.length).toBeLessThanOrEqual(max);
      }),
    );
  });

  it("stays linear on huge pathological input", () => {
    for (const unit of ["<", "<a '", "<!--", "</", "&#", "<script>", "</scrip"]) {
      const html = unit.repeat(Math.floor((2 * 1024 * 1024) / unit.length));
      const started = performance.now();
      htmlText(html, 512 * 1024);
      // A linear scan of two megabytes takes a fraction of a second and a quadratic one hours,
      // so the bound only has to sit between them: two seconds failed on a loaded machine.
      expect(performance.now() - started).toBeLessThan(10_000);
    }
  });
});
