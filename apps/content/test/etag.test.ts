import { describe, expect, it } from "vitest";
import { matchesIfNoneMatch } from "../src/etag.ts";

const TAG = `"${"a".repeat(64)}"`;

describe("matchesIfNoneMatch", () => {
  it.each([
    TAG,
    `W/${TAG}`,
    "*",
    `"other", ${TAG}`,
    `W/"other",W/${TAG}`,
    `${TAG}, "other"`,
    // Empty elements, tabs, an empty tag, and commas and non-ASCII text inside a tag.
    `, ,\t"" , "x,y", "é",${TAG} ,`,
  ])("matches %s", (header) => {
    expect(matchesIfNoneMatch(header, TAG)).toBe(true);
  });

  it.each([
    null,
    "",
    ",",
    '"other"',
    `W/"other", "${"a".repeat(63)}"`,
    // A tag inside another one is not a listed tag.
    `"W/${"a".repeat(64)}"`,
    // Malformed: the whole header is ignored, even when a well-formed part names the file.
    "a".repeat(64),
    `w/${TAG}`,
    `W/ ${TAG}`,
    `W${TAG}`,
    `${TAG} "other"`,
    `${TAG}, other`,
    `${TAG}, "open`,
    `"open, ${TAG}`,
    `"a b", ${TAG}`,
    `*, ${TAG}`,
    `${TAG}, *`,
  ])("does not match %s", (header) => {
    expect(matchesIfNoneMatch(header, TAG)).toBe(false);
  });

  it("reads a list of thousands of tags, matching or malformed at its end", () => {
    const many = Array.from({ length: 8000 }, (_, i) => `W/"${i}"`).join(", ");
    expect(matchesIfNoneMatch(`${many}, W/${TAG}`, TAG)).toBe(true);
    expect(matchesIfNoneMatch(`${many}, W/${TAG}, "`, TAG)).toBe(false);
  });
});
