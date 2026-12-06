import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** Returns the body of the first block that opens with `prelude`, matching nested braces. */
function block(source: string, prelude: string): string {
  const start = source.indexOf(prelude);
  if (start < 0) throw new Error(`${prelude} not found`);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return source.slice(open + 1, index);
  }
  throw new Error(`${prelude} is not closed`);
}

/** Splits a selector list at its top-level commas, leaving those inside `:where(...)` alone. */
function splitSelectors(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts.map((selector) =>
    selector.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim(),
  );
}

/** Top-level rules of a block as selector lists and declarations, skipping nested at-rules. */
function rules(body: string): { selectors: string[]; declarations: string }[] {
  const found: { selectors: string[]; declarations: string }[] = [];
  for (const match of body.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const prelude = (match[1] ?? "").trim();
    if (prelude.startsWith("@")) continue;
    found.push({ selectors: splitSelectors(prelude), declarations: match[2] ?? "" });
  }
  return found;
}

/** The selectors a `:where(...)` selector lists, or the selector itself. */
function whereList(selector: string): string[] {
  const inner = /^:where\((.*)\)$/.exec(selector)?.[1];
  return inner === undefined ? [selector] : splitSelectors(inner);
}

describe("theme base layer cursors", () => {
  const base = rules(block(css, "@layer base"));
  const index = (cursor: string) =>
    base.findIndex((rule) => new RegExp(`cursor:\\s*${cursor}\\b`).test(rule.declarations));
  const listed = (cursor: string) => base[index(cursor)]?.selectors.flatMap(whereList) ?? [];

  it("shows the pointer on native controls, the roles of custom ones and their labels", () => {
    const pointer = listed("pointer");
    for (const control of [
      "button",
      '[role="button"]',
      "a[href]",
      "summary",
      "select",
      "label[for]",
      '[role="checkbox"]',
      '[role="radio"]',
      '[role="switch"]',
      '[role="tab"]',
      '[role="option"]',
      '[role="menuitem"]',
      '[role="menuitemcheckbox"]',
      '[role="menuitemradio"]',
      "::file-selector-button",
    ]) {
      expect(pointer, control).toContain(control);
    }
    const inputs = pointer.find((selector) => selector.startsWith("input:is("));
    for (const type of ["checkbox", "radio", "file", "color", "range", "submit", "button"]) {
      expect(inputs, type).toContain(`[type="${type}"]`);
    }
    const wrapping = pointer.find((selector) => selector.startsWith("label:has("));
    for (const type of ["checkbox", "radio", "file"])
      expect(wrapping).toContain(`[type="${type}"]`);
    expect(wrapping).toContain('[role="switch"]');
  });

  it("keeps the text cursor on text fields, even inside a clickable card", () => {
    const text = listed("text");
    expect(text).toContain("textarea");
    expect(text).toContain('[contenteditable="true"]');
    const fields = text.find((selector) => selector.startsWith("input:not("));
    for (const type of ["checkbox", "radio", "file", "button", "submit", "hidden"]) {
      expect(fields, type).toContain(`[type="${type}"]`);
    }
  });

  it("shows not-allowed on disabled controls and their labels, natively or with aria-disabled", () => {
    const blocked = listed("not-allowed");
    for (const selector of [
      ":disabled",
      '[aria-disabled="true"]',
      "fieldset:disabled label",
      'label:has(:disabled, [aria-disabled="true"])',
      ":disabled::file-selector-button",
    ]) {
      expect(blocked, selector).toContain(selector);
    }
    // The label of a checkbox beside it (`Checkbox`, the static twin, `RadioGroup`).
    const beside = blocked.find((selector) => selector.endsWith("> * label[for]"));
    expect(beside).toContain('[type="checkbox"]');
    expect(beside).toContain('[type="radio"]');
    // Never a button: a form's disabled submit button must not mark its other labels.
    expect(beside).not.toContain("button");
  });

  it("ties every cursor rule at zero specificity, so the later one and any utility win", () => {
    const order = ["pointer", "text", "not-allowed"].map(index);
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const position of order) {
      for (const selector of base[position]?.selectors ?? []) {
        expect(
          selector.startsWith(":where(") || selector.includes("::file-selector-button"),
          selector,
        ).toBe(true);
      }
    }
  });
});

describe("theme utilities", () => {
  it("sizes the typing caret in em and leaves its color to token utilities", () => {
    const caret = block(css, "@utility typing-caret");
    expect(caret).toMatch(/width:\s*[\d.]+em/);
    expect(caret).toMatch(/height:\s*[\d.]+em/);
    expect(caret).not.toMatch(/color|background/);
  });

  it("marks the current page link through a `current:` variant on aria-current", () => {
    expect(css).toMatch(/@custom-variant current \(&\[aria-current="page"\]\);/);
  });
});
