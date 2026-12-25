// A package that declares `"sideEffects": false` lets a bundler (the review bridge's, the Workers',
// the dashboard's, the CLI's) leave out every module of it nothing uses. A module that did
// something when imported would then stop doing it without an error, so this fails for one: Biome's
// format puts every top-level statement at the start of a line, and only imports of names and
// declarations may be there.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PACKAGES = join(import.meta.dirname, "..", "packages");

const declared = readdirSync(PACKAGES).filter((name) => {
  const manifest = join(PACKAGES, name, "package.json");
  return existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).sideEffects === false;
});

const ALLOWED = [
  /^import (?!["'])/,
  /^export /,
  /^(?:const|let|type|interface|enum|declare|(?:async )?function|(?:abstract )?class)\b/,
  // The rest of a declaration, and comments.
  /^[\s})\]>`]/,
  /^(?:\/\/|\/\*)/,
];

/** The lines of `text` that start a statement which runs when the module is imported. */
export function importEffects(text: string): string[] {
  return text.split("\n").filter((line) => line && !ALLOWED.some((form) => form.test(line)));
}

describe("packages without side effects", () => {
  it("finds the packages that say so", () => {
    expect(declared).toContain("contracts");
  });

  it.each(declared)("%s does nothing on import", (name) => {
    const source = join(PACKAGES, name, "src");
    const files = readdirSync(source, { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file),
    );
    expect(files.length).toBeGreaterThan(0);
    const found = files.flatMap((file) =>
      importEffects(readFileSync(join(source, file), "utf8")).map((line) => `${file}: ${line}`),
    );
    expect(found).toEqual([]);
  });

  it("finds the forms that would be lost", () => {
    const text = [
      'import "./register.ts";',
      'import { z } from "zod";',
      "z.config({});",
      "export const a = 1;",
      "registry.set(a, 1);",
      "if (a) {",
      "  b();",
      "}",
      "globalThis.x = 1;",
      "for (const x of y) z(x);",
    ].join("\n");
    expect(importEffects(text)).toEqual([
      'import "./register.ts";',
      "z.config({});",
      "registry.set(a, 1);",
      "if (a) {",
      "globalThis.x = 1;",
      "for (const x of y) z(x);",
    ]);
  });
});
