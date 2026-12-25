import { describe, expect, it } from "vitest";
import { requestedRange } from "../src/ranges.ts";

const ETAG = `"${"d".repeat(64)}"`;
const decide = (range: string | null, size = 10) =>
  requestedRange(new Headers(range === null ? {} : { Range: range }), ETAG, size);

describe("requestedRange", () => {
  it.each([
    // What browsers send for audio and video: a probe, the whole file, a seek, the end.
    ["bytes=0-1", { offset: 0, length: 2 }],
    ["bytes=0-", { offset: 0, length: 10 }],
    ["bytes=7-", { offset: 7, length: 3 }],
    ["bytes=9-9", { offset: 9, length: 1 }],
    ["bytes=2-500", { offset: 2, length: 8 }],
    ["bytes=-3", { offset: 7, length: 3 }],
    ["bytes=-10", { offset: 0, length: 10 }],
    ["bytes=-500", { offset: 0, length: 10 }],
    ["Bytes= 2-5 ", { offset: 2, length: 4 }],
  ])("sends the part %s names", (range, part) => {
    expect(decide(range)).toEqual(part);
  });

  it.each(["bytes=10-", "bytes=10-10", `bytes=${"9".repeat(400)}-`, "bytes=-0"])(
    "has no byte for %s",
    (range) => {
      expect(decide(range)).toBe("unsatisfiable");
    },
  );

  it.each([
    null,
    "",
    "bytes=",
    "bytes=-",
    "bytes=5-2",
    "bytes=1.5-3",
    "bytes=+1-3",
    "bytes=0-1,3-4",
  ])("ignores %s", (range) => {
    expect(decide(range)).toBe("whole");
  });

  it("ignores every range of an empty file", () => {
    for (const range of ["bytes=0-", "bytes=5-", "bytes=-5", "bytes=-0"]) {
      expect(decide(range, 0)).toBe("whole");
    }
  });

  it("names exactly the bytes a reference picks, for every range of small files", () => {
    for (let size = 1; size <= 6; size++) {
      const bytes = Array.from({ length: size }, (_, index) => index);
      for (let first = 0; first <= 8; first++) {
        for (let last = first; last <= 8; last++) {
          const wanted = bytes.filter((index) => index >= first && index <= last);
          expect(decide(`bytes=${first}-${last}`, size)).toEqual(
            wanted.length === 0 ? "unsatisfiable" : { offset: wanted[0], length: wanted.length },
          );
        }
      }
    }
  });
});
