import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  downloadCollisionKey,
  isGitSegment,
  normalizePath,
  publishCollisionKey,
  validateDownloadPaths,
  validateManifestPaths,
  windowsNameProblem,
} from "./paths.ts";

const value = (raw: string) => {
  const result = normalizePath(raw);
  if (!result.ok) throw new Error(`expected ${raw} to be valid: ${result.message}`);
  return result.value;
};
const rejected = (raw: string) => {
  const result = normalizePath(raw);
  return result.ok ? null : result.message;
};

describe("normalizePath", () => {
  it("keeps canonical relative paths", () => {
    expect(value("index.html")).toBe("index.html");
    expect(value("assets/app.3f9a.js")).toBe("assets/app.3f9a.js");
  });

  it("drops empty and dot segments", () => {
    expect(value("./docs//guide/./index.html")).toBe("docs/guide/index.html");
  });

  it("normalizes Unicode to NFC so equivalent names are one path", () => {
    expect(value("cafe\u0301.html")).toBe("caf\u00e9.html");
  });

  it.each([
    ["/etc/passwd", "relative"],
    ["../secrets.txt", "`..`"],
    ["docs/../../x", "`..`"],
    ["C:/Windows/x.txt", "drive letter"],
    ["docs\\index.html", "forward slashes"],
    ["a\u0000b", "control characters"],
    ["a\nb", "control characters"],
    ["", "empty"],
    ["./", "empty"],
    ["__portifact/callback", "reserved"],
    ["__PORTIFACT/review", "reserved"],
    [`${"a".repeat(256)}.txt`, "segment is too long"],
    [`${"abcdefghij/".repeat(103)}x`, "too long"],
  ])("rejects %j", (raw, reason) => {
    expect(rejected(raw)).toContain(reason);
  });

  it("allows the reserved name below the root", () => {
    expect(value("docs/__portifact/notes.md")).toBe("docs/__portifact/notes.md");
  });

  it("never produces an unsafe path, and is idempotent", async () => {
    await fc.assert(
      fc.property(fc.string({ unit: "grapheme", maxLength: 80 }), (raw) => {
        const result = normalizePath(raw);
        if (!result.ok) return;
        const path = result.value;
        expect(path.startsWith("/")).toBe(false);
        expect(path.split("/")).not.toContain("..");
        expect(path.split("/")).not.toContain("");
        expect(path).not.toContain("\\");
        expect(path.split("/")[0]?.toLowerCase()).not.toBe("__portifact");
        expect(normalizePath(path)).toEqual(result);
      }),
      { numRuns: 2000 },
    );
  });

  it("rejects every path that tries to climb out of the root", async () => {
    const segment = fc.stringMatching(/^[a-z0-9._-]{1,8}$/);
    await fc.assert(
      fc.property(
        fc.array(segment, { maxLength: 4 }),
        fc.array(segment, { maxLength: 4 }),
        (a, b) => {
          expect(normalizePath([...a, "..", ...b].join("/")).ok).toBe(false);
        },
      ),
    );
  });
});

describe("isGitSegment", () => {
  it("matches .git and the names Windows resolves to it, nothing else", () => {
    for (const name of [".git", ".GIT", ".Git", ".git.", ".git ", ".git. .", "git~1", "GIT~1"]) {
      expect(isGitSegment(name), name).toBe(true);
    }
    for (const name of [".gitignore", "git", ".gitx", "x.git", ".git~1", "git~2", ".github"]) {
      expect(isGitSegment(name), name).toBe(false);
    }
  });
});

describe("validateManifestPaths", () => {
  it("returns the normalized paths of a valid manifest", () => {
    const result = validateManifestPaths(["index.html", "./assets/app.js", "docs/a.md"]);
    expect(result).toEqual({ ok: true, value: ["index.html", "assets/app.js", "docs/a.md"] });
  });

  it("rejects duplicates after normalization", () => {
    const result = validateManifestPaths(["a/b.txt", "a//b.txt"]);
    expect(result.ok).toBe(false);
  });

  it("rejects names that differ only by case", () => {
    const result = validateManifestPaths(["Readme.md", "README.md"]);
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("rejects a file that is also a directory", () => {
    const result = validateManifestPaths(["docs", "docs/index.html"]);
    expect(result).toMatchObject({ ok: false, code: "invalid_input" });
    if (!result.ok) expect(result.message).toContain("parent");
  });

  it("reports which entry is invalid", () => {
    const result = validateManifestPaths(["ok.txt", "../escape.txt"]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("../escape.txt");
  });

  it("rejects any .git segment, in any case and as Windows resolves it", () => {
    for (const path of [
      ".git/config",
      "src/.GIT/hooks/pre-commit",
      "a/.git",
      ".git./hooks/x",
      ".git  /config",
      "GIT~1/config",
    ]) {
      const result = validateManifestPaths(["index.html", path]);
      expect(result, path).toMatchObject({ ok: false, code: "invalid_input" });
      if (!result.ok) expect(result.message).toContain(".git folder");
    }
    expect(validateManifestPaths([".gitignore", "a.git/x", "git/x", ".github/ci.yml"]).ok).toBe(
      true,
    );
  });

  it("enforces the file count limit", () => {
    const paths = Array.from({ length: 1001 }, (_, i) => `f${i}.txt`);
    expect(validateManifestPaths(paths)).toMatchObject({ ok: false, code: "quota_exceeded" });
    expect(validateManifestPaths(paths.slice(0, 1000)).ok).toBe(true);
  });
});

describe("the two collision keys", () => {
  const PAIRS = [
    ["\u017f.txt", "s.txt"],
    ["stra\u00dfe.html", "strasse.html"],
  ];

  it.each([["A.md", "a.md"], ["\u212a.txt", "k.txt"], ...PAIRS, ["e\u0301.md", "\u00e9.md"]])(
    "the download key folds %s and %s to one name, as Windows and macOS store them",
    (a, b) => {
      expect(downloadCollisionKey(a)).toBe(downloadCollisionKey(b));
    },
  );

  it.each(PAIRS)("publishing still accepts %s next to %s, as before", (a, b) => {
    expect(validateManifestPaths([a, b])).toEqual({ ok: true, value: [a, b] });
    expect(validateManifestPaths([`docs/${a}`, `docs/${b}`]).ok).toBe(true);
  });

  it.each(PAIRS)("downloading refuses %s next to %s before writing either", (a, b) => {
    expect(validateDownloadPaths([a, b])).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("keeps what publishing refused before: case pairs, and NFC next to NFD (one canonical path)", () => {
    expect(validateManifestPaths(["A.md", "a.md"]).ok).toBe(false);
    // The Kelvin sign lower-cases to `k`: publishing refused it before, and still does.
    expect(validateManifestPaths(["\u212a.txt", "k.txt"]).ok).toBe(false);
    // An NFD path is made canonical (NFC) at publish, so it is the same path as its NFC twin.
    expect(validateManifestPaths(["e\u0301.md", "\u00e9.md"]).ok).toBe(false);
    expect(publishCollisionKey("Stra\u00dfe.HTML")).toBe("stra\u00dfe.html");
  });
});

describe("windowsNameProblem", () => {
  it.each([
    "CON",
    "CON .txt",
    "com0",
    "LPT0.txt",
    "CONIN$",
    "CONOUT$",
    "CLOCK$",
    "a:b",
    "x.",
    "y ",
  ])("refuses %s", (segment) => {
    expect(windowsNameProblem(segment)).not.toBeNull();
  });

  it.each(["console.txt", "com10", "a.b", "nulled"])("allows %s", (segment) => {
    expect(windowsNameProblem(segment)).toBeNull();
  });
});
