import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256OfBlob, WHOLE_BLOB_BYTES } from "./hash.ts";

afterEach(() => vi.unstubAllGlobals());

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

describe("sha256OfBlob", () => {
  it("gives the same digest natively and in chunks, for every small length and random large ones", async () => {
    const lengths = [...Array(130).keys(), 65_535, 65_536, 65_537, 1_000_003];
    const blobs = lengths.map((length) => {
      const bytes = randomBytes(length);
      return { blob: new Blob([bytes]), expected: sha(bytes) };
    });
    for (const { blob, expected } of blobs) expect(await sha256OfBlob(blob)).toBe(expected);
    // Without a secure context there is no native hash.
    vi.stubGlobal("crypto", {});
    for (const { blob, expected } of blobs) expect(await sha256OfBlob(blob)).toBe(expected);
  });

  it("never reads a blob over the limit whole", async () => {
    const bytes = new Uint8Array(1_000).fill(7);
    const blob = new Blob([bytes]);
    const whole = vi.spyOn(blob, "arrayBuffer");
    Object.defineProperty(blob, "size", { value: WHOLE_BLOB_BYTES + 1 });
    expect(await sha256OfBlob(blob)).toBe(sha(bytes));
    expect(whole).not.toHaveBeenCalled();
  });
});
